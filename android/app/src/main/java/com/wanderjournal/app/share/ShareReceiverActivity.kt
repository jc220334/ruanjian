package com.wanderjournal.app.share

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import com.wanderjournal.app.MainActivity

class ShareReceiverActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val targetPath = buildShareTargetPath(intent)
        val mainIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(MainActivity.EXTRA_TARGET_PATH, targetPath)
        }
        startActivity(mainIntent)
        finish()
    }

    private fun buildShareTargetPath(incoming: Intent?): String {
        if (incoming?.action != Intent.ACTION_SEND) {
            return "/share-target"
        }
        val title = incoming.getStringExtra(Intent.EXTRA_SUBJECT)
            ?: incoming.getStringExtra(Intent.EXTRA_TITLE)
            ?: ""
        val text = incoming.getStringExtra(Intent.EXTRA_TEXT) ?: ""
        val type = incoming.type ?: ""

        val effectiveText = when {
            text.isNotBlank() -> text
            type.startsWith("image/") -> "已从系统相册分享图片，请在同行计划的素材导入页上传截图以完成本地预脱敏 OCR。"
            else -> ""
        }

        val builder = Uri.Builder()
            .path("/share-target")
        if (title.isNotBlank()) builder.appendQueryParameter("title", title)
        if (effectiveText.isNotBlank()) builder.appendQueryParameter("text", effectiveText)
        return builder.build().toString()
    }
}
