package com.healthyagent.running.ui.web

import android.annotation.SuppressLint
import android.os.Bundle
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.WindowCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import java.io.ByteArrayInputStream

/** 调试版专用验收入口。独立来源，仅加载 APK 资源和合成数据。 */
class UiDemoActivity : ComponentActivity() {
    private lateinit var view: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = true
        val host = "liuying-review.invalid"
        val reviewPath = "/assets/review/"
        val entry = "https://$host${reviewPath}app.html#/settings"
        val assets = WebViewAssetLoader.Builder()
            .setDomain(host)
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        view = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
            webViewClient = object : WebViewClientCompat() {
                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest,
                ): Boolean {
                    val url = request.url
                    if (url.scheme != "https" || url.host != host || url.port != -1 ||
                        url.userInfo != null
                    ) return true
                    if (url.encodedPath == "${reviewPath}exit-demo.html") {
                        finish()
                        return true
                    }
                    return url.encodedPath != "${reviewPath}app.html"
                }

                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse {
                    val url = request.url
                    if (url.scheme == "https" && url.host == host && url.port == -1 &&
                        url.userInfo == null && url.encodedPath?.let {
                            it.startsWith(reviewPath) || it.startsWith("/assets/web/")
                        } == true
                    ) {
                        assets.shouldInterceptRequest(url)?.let { return it }
                    }
                    return WebResourceResponse(
                        "text/plain",
                        "UTF-8",
                        403,
                        "Blocked",
                        emptyMap(),
                        ByteArrayInputStream(ByteArray(0)),
                    )
                }
            }
        }
        WebView.setWebContentsDebuggingEnabled(true)
        setContentView(view)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (view.canGoBack()) view.goBack() else finish()
            }
        })
        view.loadUrl(entry)
    }

    override fun onDestroy() {
        view.destroy()
        super.onDestroy()
    }
}

