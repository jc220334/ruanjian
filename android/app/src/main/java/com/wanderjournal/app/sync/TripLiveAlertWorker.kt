package com.wanderjournal.app.sync

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.wanderjournal.app.MainActivity
import com.wanderjournal.app.R
import com.wanderjournal.app.data.AndroidPrefs
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

class TripLiveAlertWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val prefs = AndroidPrefs(applicationContext)
        val tripId = prefs.activeTripId
        if (tripId.isBlank()) return Result.success()

        return try {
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
                    val version = data.optInt("version", 0)
                    if (version > prefs.lastNotifiedVersion && prefs.lastNotifiedVersion > 0) {
                        val title = data.optString("title", "行程已更新")
                        val capsule = data.optJSONObject("oppoCardHints")
                            ?.optString("watchSummary", "同伴发布了新版本行程，点击查看变更详情。")
                            ?: "同伴发布了新版本行程，点击查看变更详情。"
                        showNotification(tripId, title, capsule, version)
                    }
                    if (version > prefs.lastNotifiedVersion) {
                        prefs.lastNotifiedVersion = version
                    }
                }
            }
            conn.disconnect()
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }

    private fun showNotification(
        tripId: String,
        title: String,
        body: String,
        version: Int,
    ) {
        ensureChannel()
        val intent = Intent(applicationContext, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(MainActivity.EXTRA_TARGET_PATH, "/trips/$tripId/live")
        }
        val pendingIntent = PendingIntent.getActivity(
            applicationContext,
            version,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val notification = NotificationCompat.Builder(applicationContext, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle("$title · v$version 已更新")
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_EVENT)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        try {
            NotificationManagerCompat.from(applicationContext).notify(version, notification)
        } catch (_: SecurityException) {
            // POST_NOTIFICATIONS not granted yet on Android 13+
        }
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channel = NotificationChannel(
                CHANNEL_ID,
                "行程变更与集合提醒",
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = "同步到锁屏、ColorOS 流体云与 OPPO Watch 的低敏行程变更提醒"
            }
            manager.createNotificationChannel(channel)
        }
    }

    companion object {
        private const val WORK_NAME = "wander_trip_live_alert_sync"
        private const val CHANNEL_ID = "trip_live_alerts"

        fun schedule(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val request = PeriodicWorkRequestBuilder<TripLiveAlertWorker>(
                15,
                TimeUnit.MINUTES,
            )
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                request,
            )
        }
    }
}
