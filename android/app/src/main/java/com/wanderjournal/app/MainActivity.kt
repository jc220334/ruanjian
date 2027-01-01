package com.wanderjournal.app

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.MediaStore
import android.view.View
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import com.wanderjournal.app.bridge.WanderJsBridge
import com.wanderjournal.app.data.AndroidPrefs
import java.io.File

class MainActivity : AppCompatActivity() {

    private lateinit var prefs: AndroidPrefs
    private lateinit var webView: WebView
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private lateinit var errorOverlay: View
    private lateinit var errorMessage: TextView
    private lateinit var jsBridge: WanderJsBridge

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var cameraOutputUri: Uri? = null

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        val callback = filePathCallback ?: return@registerForActivityResult
        filePathCallback = null

        val uris = if (result.resultCode == RESULT_OK) {
            val data = result.data
            when {
                data?.clipData != null -> {
                    val clip = data.clipData!!
                    Array(clip.itemCount) { idx -> clip.getItemAt(idx).uri }
                }
                data?.data != null -> arrayOf(data.data!!)
                cameraOutputUri != null -> arrayOf(cameraOutputUri!!)
                else -> emptyArray()
            }
        } else {
            emptyArray()
        }
        callback.onReceiveValue(uris)
        cameraOutputUri = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        setContentView(R.layout.activity_main)

        prefs = AndroidPrefs(this)
        webView = findViewById(R.id.main_webview)
        swipeRefresh = findViewById(R.id.swipe_refresh)
        errorOverlay = findViewById(R.id.error_overlay)
        errorMessage = findViewById(R.id.error_message)

        findViewById<View>(R.id.btn_retry).setOnClickListener {
            hideError()
            webView.reload()
        }
        findViewById<View>(R.id.btn_server_settings).setOnClickListener {
            showServerSettingsDialog()
        }

        jsBridge = WanderJsBridge(
            activity = this,
            prefs = prefs,
            onOpenServerSettings = { showServerSettingsDialog() },
        )

        setupWebView()
        setupEdgeToEdgeInsets()
        setupBackNavigation()

        swipeRefresh.setOnRefreshListener {
            webView.reload()
        }

        val initialUrl = resolveTargetUrl(intent)
        webView.loadUrl(initialUrl)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val url = resolveTargetUrl(intent)
        hideError()
        webView.loadUrl(url)
    }

    override fun onDestroy() {
        jsBridge.release()
        webView.destroy()
        super.onDestroy()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        with(webView.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            cacheMode = WebSettings.LOAD_DEFAULT
            userAgentString = "$userAgentString WanderJournalAndroid/${BuildConfig.VERSION_NAME}"
        }

        webView.addJavascriptInterface(jsBridge, "WanderAndroid")

        webView.setOnScrollChangeListener { _, _, scrollY, _, _ ->
            val currentPath = webView.url?.let { Uri.parse(it).path } ?: "/"
            val isMapCanvasRoute =
                currentPath.startsWith("/trip/") || currentPath.endsWith("/map")
            swipeRefresh.isEnabled = scrollY == 0 && !isMapCanvasRoute
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                view: WebView?,
                callback: ValueCallback<Array<Uri>>,
                params: FileChooserParams,
            ): Boolean {
                filePathCallback?.onReceiveValue(emptyArray())
                filePathCallback = callback

                val captureIntent = createCameraIntent()
                val contentIntent = params.createIntent()
                val chooser = Intent(Intent.ACTION_CHOOSER).apply {
                    putExtra(Intent.EXTRA_INTENT, contentIntent)
                    putExtra(Intent.EXTRA_TITLE, "拍照或选择截图")
                    if (captureIntent != null) {
                        putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(captureIntent))
                    }
                }
                return try {
                    fileChooserLauncher.launch(chooser)
                    true
                } catch (_: Exception) {
                    filePathCallback = null
                    false
                }
            }

            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?,
            ) {
                AlertDialog.Builder(this@MainActivity)
                    .setTitle("位置权限说明")
                    .setMessage("漫游志希望使用您的当前位置，以提供更准确的路线与集合导航。")
                    .setPositiveButton("允许") { _, _ -> callback?.invoke(origin, true, false) }
                    .setNegativeButton("暂不") { _, _ -> callback?.invoke(origin, false, false) }
                    .show()
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest,
            ): Boolean {
                val uri = request.url
                val scheme = uri.scheme?.lowercase() ?: return false
                val host = uri.host?.lowercase() ?: ""

                if (scheme == "wanderjournal") {
                    val path = buildString {
                        if (host.isNotBlank()) append("/$host")
                        append(uri.path ?: "")
                        if (!uri.query.isNullOrBlank()) append("?${uri.query}")
                    }.ifBlank { "/" }
                    view?.loadUrl("${prefs.serverBaseUrl}$path")
                    return true
                }

                if (scheme in setOf("baidumap", "androidamap", "bdapp", "tel", "mailto", "webcal")) {
                    return openExternalIntent(uri)
                }

                if (host.endsWith("12306.cn") || host.endsWith("ctrip.com") || host.endsWith("qunar.com")) {
                    return openExternalIntent(uri)
                }

                return false
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                swipeRefresh.isRefreshing = false
                CookieManager.getInstance().flush()
                injectAndroidInsets()
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest,
                error: WebResourceError,
            ) {
                if (request.isForMainFrame) {
                    swipeRefresh.isRefreshing = false
                    showError("无法连接到服务端（${prefs.serverBaseUrl}）。请确认服务已启动或切换为真机局域网地址。")
                }
            }
        }
    }

    private fun setupEdgeToEdgeInsets() {
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.root_container)) { _, insets ->
            val sysBars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            val topDp = (sysBars.top / density).toInt()
            val bottomDp = (sysBars.bottom / density).toInt()
            val imeDp = (ime.bottom / density).toInt()
            injectAndroidInsets(topDp, bottomDp, imeDp)
            insets
        }
    }

    private fun injectAndroidInsets(topDp: Int = 0, bottomDp: Int = 0, imeDp: Int = 0) {
        val script = """
            (function(){
              var s = document.documentElement && document.documentElement.style;
              if (!s) return;
              s.setProperty('--android-inset-top', '${topDp}px');
              s.setProperty('--android-inset-bottom', '${bottomDp}px');
              s.setProperty('--android-inset-ime', '${imeDp}px');
            })();
        """.trimIndent()
        webView.evaluateJavascript(script, null)
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    webView.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('wander:android-back', { cancelable: true }))",
                    ) { result ->
                        val shouldContinue = result == "true" || result == "null"
                        if (shouldContinue) {
                            if (webView.canGoBack()) {
                                webView.goBack()
                            } else {
                                isEnabled = false
                                onBackPressedDispatcher.onBackPressed()
                                isEnabled = true
                            }
                        }
                    }
                }
            },
        )
    }

    private fun resolveTargetUrl(incoming: Intent?): String {
        val extraPath = incoming?.getStringExtra(EXTRA_TARGET_PATH)
        if (!extraPath.isNullOrBlank()) {
            val normalized = if (extraPath.startsWith("/")) extraPath else "/$extraPath"
            return "${prefs.serverBaseUrl}$normalized"
        }

        val data = incoming?.data
        if (data != null) {
            return when (data.scheme?.lowercase()) {
                "wanderjournal" -> {
                    val path = buildString {
                        if (!data.host.isNullOrBlank()) append("/${data.host}")
                        append(data.path ?: "")
                        if (!data.query.isNullOrBlank()) append("?${data.query}")
                    }.ifBlank { "/" }
                    "${prefs.serverBaseUrl}$path"
                }
                "http", "https" -> data.toString()
                else -> prefs.serverBaseUrl
            }
        }
        return prefs.serverBaseUrl
    }

    private fun createCameraIntent(): Intent? {
        return try {
            val dir = File(cacheDir, "camera").apply { mkdirs() }
            val photoFile = File(dir, "capture_${System.currentTimeMillis()}.jpg")
            val uri = FileProvider.getUriForFile(
                this,
                "$packageName.fileprovider",
                photoFile,
            )
            cameraOutputUri = uri
            Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                putExtra(MediaStore.EXTRA_OUTPUT, uri)
                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun openExternalIntent(uri: Uri): Boolean {
        return try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun showError(msg: String) {
        errorMessage.text = msg
        errorOverlay.visibility = View.VISIBLE
    }

    private fun hideError() {
        errorOverlay.visibility = View.GONE
    }

    private fun showServerSettingsDialog() {
        val input = EditText(this).apply {
            setText(prefs.serverBaseUrl)
            hint = "http://192.168.1.100:3000"
            setSingleLine(true)
        }
        AlertDialog.Builder(this)
            .setTitle("服务端地址设置")
            .setMessage("模拟器默认使用 http://10.0.2.2:3000；真机联调请填写电脑局域网 IP 或生产 HTTPS 域名。")
            .setView(input)
            .setPositiveButton("保存并重新加载") { _, _ ->
                prefs.serverBaseUrl = input.text?.toString() ?: ""
                hideError()
                webView.loadUrl(prefs.serverBaseUrl)
            }
            .setNegativeButton("取消", null)
            .show()
    }

    companion object {
        const val EXTRA_TARGET_PATH = "wander_target_path"
    }
}
