package com.wanderjournal.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import com.wanderjournal.app.MainActivity
import com.wanderjournal.app.R
import com.wanderjournal.app.data.AndroidPrefs
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class TripActionCardWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
    ) {
        val pendingResult = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                updateWidgets(context, appWidgetManager, appWidgetIds)
            } finally {
                pendingResult.finish()
            }
        }
    }

    private fun updateWidgets(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
    ) {
        val prefs = AndroidPrefs(context)
        val tripId = prefs.activeTripId
        var title = prefs.activeTripTitle.ifBlank { context.getString(R.string.widget_empty_title) }
        var capsule = context.getString(R.string.widget_empty_subtitle)
        var location = ""

        if (tripId.isNotBlank()) {
            try {
                val tokenQuery = if (prefs.activeCalendarToken.isNotBlank()) {
                    "?token=${prefs.activeCalendarToken}"
                } else {
                    ""
                }
                val endpoint = "${prefs.serverBaseUrl}/api/trips/$tripId/action-card$tokenQuery"
                val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 5000
                    readTimeout = 5000
                    setRequestProperty("X-Client-Platform", "android-app")
                    if (prefs.activeSessionToken.isNotBlank()) {
                        setRequestProperty("Authorization", "Bearer ${prefs.activeSessionToken}")
                    }
                }
                if (conn.responseCode in 200..299) {
                    val body = conn.inputStream.bufferedReader().use { it.readText() }
                    val data = JSONObject(body).optJSONObject("data")
                    if (data != null) {
                        title = data.optString("title", title)
                        val hints = data.optJSONObject("oppoCardHints")
                        capsule = hints?.optString("capsuleText", capsule) ?: capsule
                        location = data.optString("meetupLocation", "")
                    }
                }
                conn.disconnect()
            } catch (_: Exception) {
                capsule = "离线状态 · 点击查看本地行程"
            }
        }

        val targetPath = if (tripId.isNotBlank()) "/trips/$tripId/plan" else "/mobile"
        val launchIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(MainActivity.EXTRA_TARGET_PATH, targetPath)
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            0,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        for (widgetId in appWidgetIds) {
            val views = RemoteViews(context.packageName, R.layout.widget_trip_action_card).apply {
                setTextViewText(R.id.widget_trip_title, title)
                setTextViewText(R.id.widget_trip_capsule, capsule)
                setTextViewText(
                    R.id.widget_trip_location,
                    if (location.isNotBlank()) "集合点：$location" else "点击打开漫游志查看详情",
                )
                setOnClickPendingIntent(R.id.widget_root, pendingIntent)
            }
            appWidgetManager.updateAppWidget(widgetId, views)
        }
    }

    companion object {
        fun refreshAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val component = ComponentName(context, TripActionCardWidgetProvider::class.java)
            val ids = manager.getAppWidgetIds(component)
            if (ids.isNotEmpty()) {
                val intent = Intent(context, TripActionCardWidgetProvider::class.java).apply {
                    action = AppWidgetManager.ACTION_APPWIDGET_UPDATE
                    putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
                }
                context.sendBroadcast(intent)
            }
        }
    }
}
