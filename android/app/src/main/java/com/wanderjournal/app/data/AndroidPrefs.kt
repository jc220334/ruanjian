package com.wanderjournal.app.data

import android.content.Context
import android.content.SharedPreferences
import com.wanderjournal.app.BuildConfig

class AndroidPrefs(context: Context) {
    private val prefs: SharedPreferences =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    var serverBaseUrl: String
        get() = normalizeBaseUrl(prefs.getString(KEY_SERVER_BASE_URL, null) ?: BuildConfig.DEFAULT_SERVER_URL)
        set(value) {
            prefs.edit().putString(KEY_SERVER_BASE_URL, normalizeBaseUrl(value)).apply()
        }

    var activeTripId: String
        get() = prefs.getString(KEY_ACTIVE_TRIP_ID, "") ?: ""
        set(value) {
            prefs.edit().putString(KEY_ACTIVE_TRIP_ID, value.trim()).apply()
        }

    var activeTripTitle: String
        get() = prefs.getString(KEY_ACTIVE_TRIP_TITLE, "") ?: ""
        set(value) {
            prefs.edit().putString(KEY_ACTIVE_TRIP_TITLE, value.trim()).apply()
        }

    var activeSessionToken: String
        get() = prefs.getString(KEY_ACTIVE_SESSION_TOKEN, "") ?: ""
        set(value) {
            prefs.edit().putString(KEY_ACTIVE_SESSION_TOKEN, value.trim()).apply()
        }

    var activeCalendarToken: String
        get() = prefs.getString(KEY_ACTIVE_CALENDAR_TOKEN, "") ?: ""
        set(value) {
            prefs.edit().putString(KEY_ACTIVE_CALENDAR_TOKEN, value.trim()).apply()
        }

    var lastNotifiedVersion: Int
        get() = prefs.getInt(KEY_LAST_NOTIFIED_VERSION, 0)
        set(value) {
            prefs.edit().putInt(KEY_LAST_NOTIFIED_VERSION, value).apply()
        }

    fun normalizeBaseUrl(raw: String): String {
        val trimmed = raw.trim().trimEnd('/')
        if (trimmed.isEmpty()) return BuildConfig.DEFAULT_SERVER_URL
        return if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            trimmed
        } else {
            "http://$trimmed"
        }
    }

    companion object {
        private const val PREFS_NAME = "wander_journal_android_prefs"
        private const val KEY_SERVER_BASE_URL = "server_base_url"
        private const val KEY_ACTIVE_TRIP_ID = "active_trip_id"
        private const val KEY_ACTIVE_TRIP_TITLE = "active_trip_title"
        private const val KEY_ACTIVE_SESSION_TOKEN = "active_session_token"
        private const val KEY_ACTIVE_CALENDAR_TOKEN = "active_calendar_token"
        private const val KEY_LAST_NOTIFIED_VERSION = "last_notified_version"
    }
}
