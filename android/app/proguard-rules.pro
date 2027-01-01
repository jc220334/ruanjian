-keep class com.wanderjournal.app.bridge.WanderJsBridge { *; }
-keepclassmembers class com.wanderjournal.app.bridge.WanderJsBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface
