package com.wanderjournal.app.bridge

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.speech.tts.TextToSpeech
import android.view.HapticFeedbackConstants
import android.webkit.JavascriptInterface
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import com.wanderjournal.app.BuildConfig
import com.wanderjournal.app.data.AndroidPrefs
import com.wanderjournal.app.sync.TripLiveAlertWorker
import com.wanderjournal.app.widget.TripActionCardWidgetProvider
import org.json.JSONObject
import java.io.File
import java.util.Locale

class WanderJsBridge(
    private val activity: Activity,
    private val prefs: AndroidPrefs,
    private val onOpenServerSettings: () -> Unit,
) : TextToSpeech.OnInitListener {

    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var pendingUtterance: Pair<String, String>? = null

    init {
        tts = TextToSpeech(activity.applicationContext, this)
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            val langResult = tts?.setLanguage(Locale.SIMPLIFIED_CHINESE)
            ttsReady = langResult != TextToSpeech.LANG_MISSING_DATA &&
                langResult != TextToSpeech.LANG_NOT_SUPPORTED
            val queued = pendingUtterance
            if (ttsReady && queued != null) {
                pendingUtterance = null
                tts?.speak(queued.second, TextToSpeech.QUEUE_FLUSH, null, queued.first)
            }
        }
    }

    fun release() {
        tts?.stop()
        tts?.shutdown()
        tts = null
    }

    @JavascriptInterface
    fun getAppInfo(): String {
        val manufacturer = Build.MANUFACTURER ?: ""
        val brand = Build.BRAND ?: ""
        val isColorOs = manufacturer.equals("OPPO", ignoreCase = true) ||
            brand.equals("OPPO", ignoreCase = true) ||
            brand.equals("OnePlus", ignoreCase = true) ||
            brand.equals("realme", ignoreCase = true)

        return JSONObject().apply {
            put("packageName", activity.packageName)
            put("versionName", BuildConfig.VERSION_NAME)
            put("versionCode", BuildConfig.VERSION_CODE)
            put("manufacturer", manufacturer)
            put("brand", brand)
            put("model", Build.MODEL ?: "")
            put("sdkInt", Build.VERSION.SDK_INT)
            put("isColorOs", isColorOs)
            put("serverBaseUrl", prefs.serverBaseUrl)
        }.toString()
    }

    @JavascriptInterface
    fun setSystemBars(statusBarColor: String, navBarColor: String, darkIcons: Boolean) {
        activity.runOnUiThread {
            try {
                val window = activity.window
                window.statusBarColor = Color.parseColor(statusBarColor)
                window.navigationBarColor = Color.parseColor(navBarColor)
                val controller = WindowCompat.getInsetsController(window, window.decorView)
                controller.isAppearanceLightStatusBars = darkIcons
                controller.isAppearanceLightNavigationBars = darkIcons
            } catch (_: Exception) {
                // Ignore malformed color input from JS
            }
        }
    }

    @JavascriptInterface
    fun haptic(kind: String) {
        activity.runOnUiThread {
            val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val manager = activity.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                manager?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                activity.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }

            if (vibrator != null && vibrator.hasVibrator()) {
                val effect = when (kind) {
                    "impact" -> VibrationEffect.createOneShot(18, VibrationEffect.DEFAULT_AMPLITUDE)
                    "success" -> VibrationEffect.createWaveform(longArrayOf(0, 12, 40, 16), -1)
                    "warning" -> VibrationEffect.createWaveform(longArrayOf(0, 20, 30, 20), -1)
                    else -> VibrationEffect.createOneShot(10, 90)
                }
                vibrator.vibrate(effect)
            } else {
                activity.window.decorView.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
            }
        }
    }

    @JavascriptInterface
    fun shareText(title: String, text: String, url: String): Boolean {
        return try {
            val combined = if (url.isNotBlank()) "$text\n$url" else text
            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TITLE, title)
                putExtra(Intent.EXTRA_SUBJECT, title)
                putExtra(Intent.EXTRA_TEXT, combined)
            }
            val chooser = Intent.createChooser(sendIntent, title.ifBlank { "分享行程" })
            activity.runOnUiThread { activity.startActivity(chooser) }
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun readClipboardText(): String {
        return try {
            val cm = activity.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            val clip: ClipData? = cm?.primaryClip
            if (clip != null && clip.itemCount > 0) {
                clip.getItemAt(0).coerceToText(activity)?.toString() ?: ""
            } else {
                ""
            }
        } catch (_: Exception) {
            ""
        }
    }

    @JavascriptInterface
    fun speakTts(utteranceId: String, text: String): Boolean {
        if (text.isBlank()) return false
        return try {
            activity.runOnUiThread {
                val engine = tts ?: return@runOnUiThread
                if (!ttsReady) {
                    pendingUtterance = utteranceId to text
                    return@runOnUiThread
                }
                engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun stopTts() {
        activity.runOnUiThread {
            tts?.stop()
        }
    }

    @JavascriptInterface
    fun importCalendarIcs(filename: String, icsContent: String): Boolean {
        if (icsContent.isBlank()) return false
        return try {
            val safeName = filename.replace(Regex("[^a-zA-Z0-9._\\-\\u4e00-\\u9fa5]"), "_")
                .ifBlank { "wander-trip.ics" }
            val dir = File(activity.cacheDir, "calendar").apply { mkdirs() }
            val file = File(dir, safeName)
            file.writeText(icsContent, Charsets.UTF_8)
            val uri = FileProvider.getUriForFile(
                activity,
                "${activity.packageName}.fileprovider",
                file,
            )
            val viewIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "text/calendar")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            activity.runOnUiThread {
                activity.startActivity(Intent.createChooser(viewIntent, "导入系统日历"))
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun openMapNavigation(
        lat: Double,
        lng: Double,
        label: String,
        coordSystem: String,
        mode: String,
    ): Boolean {
        val encodedLabel = Uri.encode(label)
        val baiduMode = when (mode) {
            "walk" -> "walking"
            "metro" -> "transit"
            else -> "driving"
        }
        val candidates = listOf(
            "baidumap://map/direction?destination=latlng:$lat,$lng|name:$encodedLabel&mode=$baiduMode&coord_type=${if (coordSystem == "bd09") "bd09ll" else "gcj02"}&src=andr.wanderjournal.app",
            "geo:$lat,$lng?q=$lat,$lng($encodedLabel)",
            "https://api.map.baidu.com/marker?location=$lat,$lng&title=$encodedLabel&content=$encodedLabel&output=html&coord_type=bd09ll&src=webapp.wanderjournal.app",
        )
        for (uriString in candidates) {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uriString))
            if (intent.resolveActivity(activity.packageManager) != null) {
                activity.runOnUiThread { activity.startActivity(intent) }
                return true
            }
        }
        return false
    }

    @JavascriptInterface
    fun syncActiveTrip(
        tripId: String,
        title: String,
        sessionToken: String,
        calendarToken: String,
    ) {
        if (tripId.isBlank()) return
        prefs.activeTripId = tripId
        if (title.isNotBlank()) prefs.activeTripTitle = title
        if (sessionToken.isNotBlank()) prefs.activeSessionToken = sessionToken
        if (calendarToken.isNotBlank()) prefs.activeCalendarToken = calendarToken

        TripActionCardWidgetProvider.refreshAll(activity.applicationContext)
        TripLiveAlertWorker.schedule(activity.applicationContext)
    }

    @JavascriptInterface
    fun openServerSettings() {
        activity.runOnUiThread { onOpenServerSettings() }
    }
}
