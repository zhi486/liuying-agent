package com.healthyagent.running.ui.web

import android.graphics.Color
import android.app.Activity
import android.content.ContextWrapper
import android.content.Intent
import android.net.Uri
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.platform.LocalContext
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.BackHandler
import androidx.activity.result.contract.ActivityResultContracts
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import com.healthyagent.running.BuildConfig
import com.healthyagent.running.agent.AgentTaskService
import com.healthyagent.running.agent.cloud.CloudAgentService
import com.healthyagent.running.agent.memory.MemoryService
import com.healthyagent.running.agent.memory.MemoryDocumentExport
import com.healthyagent.running.coordinator.AppCoordinator
import com.healthyagent.running.coordinator.RunCommandDispatcher
import java.io.ByteArrayInputStream

private const val APP_ASSET_HOST = "appassets.androidplatform.net"
private const val WEB_ROOT_PATH = "/assets/web/"
private const val WEB_ENTRY_URL = "https://$APP_ASSET_HOST${WEB_ROOT_PATH}index.html#/agent"

/**
 * 正式 React 宿主：只加载 APK 内资源，并通过受限 WebMessage Bridge 消费原生快照。
 */
@Composable
fun WebPreviewHost(
    coordinator: AppCoordinator,
    commandDispatcher: RunCommandDispatcher,
    agentTaskService: AgentTaskService,
    memoryService: MemoryService,
    cloudAgentService: CloudAgentService,
    voiceInputService: com.healthyagent.running.agent.voice.VoiceInputService,
    mcpManagementService: com.healthyagent.running.agent.mcp.McpManagementService,
    modifier: Modifier = Modifier,
) {
    var activeWebView by remember { mutableStateOf<WebView?>(null) }
    var skillFile by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }
    fun finishSkillFile(uri: Uri?) {
        val callback = skillFile ?: return
        skillFile = null
        callback.onReceiveValue(uri?.let { arrayOf(it) })
    }
    val skillPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        finishSkillFile(uri?.takeIf {
            it.scheme == "content" && activeWebView?.url?.startsWith(WEB_ENTRY_URL.substringBefore('#') + "#/settings/plugins") == true
        })
    }
    val activity = generateSequence(LocalContext.current) { (it as? ContextWrapper)?.baseContext }
        .filterIsInstance<Activity>().firstOrNull()
    BackHandler(enabled = activeWebView != null) {
        val view = activeWebView
        if (view != null && view.url?.let { Uri.parse(it).isTrustedEntry() } == true) {
            // 页面按钮与系统返回共用导航；根页面退到后台，不停止跑步服务。
            view.evaluateJavascript(
                "window.dispatchEvent(new Event('liuying:navigate-back', {cancelable:true}))",
            ) { unhandled ->
                if (unhandled == "true" && activeWebView === view) activity?.moveTaskToBack(true)
            }
        } else activity?.moveTaskToBack(true)
    }
    val scope = rememberCoroutineScope()
    val resolver = LocalContext.current.applicationContext.contentResolver
    var pendingFile by remember { mutableStateOf<kotlinx.coroutines.CompletableDeferred<android.net.Uri?>?>(null) }
    val attachmentLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        pendingFile?.complete(uri)
    }
    var exportController by remember { mutableStateOf<MemoryDocumentExport?>(null) }
    val documentLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/markdown")) { uri ->
        exportController?.selected(uri?.let { selected ->
            {
                require(selected.scheme == "content")
                checkNotNull(resolver.openOutputStream(selected, "w")).bufferedWriter(Charsets.UTF_8)
            }
        })
    }
    val memoryDocumentExport = remember(scope, memoryService) {
        MemoryDocumentExport(scope, { documentLauncher.launch("流萤长期记忆.md") }, memoryService::document)
            .also { exportController = it }
    }
    val nativeBridge = remember(coordinator, commandDispatcher, agentTaskService, memoryService, cloudAgentService, voiceInputService, mcpManagementService, scope, memoryDocumentExport) {
        NativeWebBridge(coordinator, commandDispatcher, agentTaskService, memoryService, scope, cloudAgentService, voiceInputService, mcpManagementService, memoryDocumentExport,
            ChatAttachment(resolver, cloudAgentService, { activeWebView?.url == WEB_ENTRY_URL }) {
                check(pendingFile == null)
                val result = kotlinx.coroutines.CompletableDeferred<android.net.Uri?>()
                pendingFile = result
                try {
                    attachmentLauncher.launch(arrayOf("*/*"))
                    result.await()
                } finally { pendingFile = null }
            })
    }

    DisposableEffect(Unit) {
        onDispose {
            finishSkillFile(null)
            nativeBridge.detach()
            activeWebView?.apply {
                stopLoading()
                loadUrl("about:blank")
                removeAllViews()
                destroy()
            }
            activeWebView = null
        }
    }

    AndroidView(
        modifier = modifier,
        factory = { context ->
            val assetLoader = WebViewAssetLoader.Builder()
                .setDomain(APP_ASSET_HOST)
                .setHttpAllowed(false)
                .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
                .build()

            WebView(context).apply {
                activeWebView = this
                setBackgroundColor(Color.TRANSPARENT)
                isVerticalScrollBarEnabled = false
                overScrollMode = WebView.OVER_SCROLL_NEVER
                settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    allowFileAccess = false
                    allowContentAccess = false
                    mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                    javaScriptCanOpenWindowsAutomatically = false
                    setSupportMultipleWindows(false)
                    mediaPlaybackRequiresUserGesture = true
                }
                webChromeClient = object : WebChromeClient() {
                    override fun onShowFileChooser(
                        webView: WebView,
                        filePathCallback: ValueCallback<Array<Uri>>,
                        fileChooserParams: FileChooserParams,
                    ): Boolean {
                        val uri = webView.url?.let(Uri::parse)
                        if (webView !== activeWebView || uri?.isTrustedEntry() != true ||
                            uri.fragment != "/settings/plugins" || skillFile != null ||
                            fileChooserParams.mode != FileChooserParams.MODE_OPEN ||
                            fileChooserParams.isCaptureEnabled
                        ) return false
                        skillFile = filePathCallback
                        try {
                            skillPicker.launch(arrayOf("text/*", "application/octet-stream"))
                        } catch (_: android.content.ActivityNotFoundException) {
                            finishSkillFile(null)
                        }
                        return true
                    }
                }
                nativeBridge.attach(this)
                WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
                webViewClient = LocalAssetsOnlyClient(
                    assetLoader = assetLoader,
                    onDocumentChanged = {
                        finishSkillFile(null)
                        nativeBridge.resetDocument()
                    },
                    onOpenDemo = if (BuildConfig.UI_DEMO_ENABLED && activity != null) {
                        {
                            activity.startActivity(
                                Intent().setClassName(
                                    activity,
                                    "com.healthyagent.running.ui.web.UiDemoActivity",
                                ),
                            )
                        }
                    } else null,
                )
                loadUrl(WEB_ENTRY_URL)
            }
        },
    )
}

private class LocalAssetsOnlyClient(
    private val assetLoader: WebViewAssetLoader,
    private val onDocumentChanged: () -> Unit,
    private val onOpenDemo: (() -> Unit)?,
) : WebViewClientCompat() {

    override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
        onDocumentChanged()
        super.onPageStarted(view, url, favicon)
    }

    override fun onPageFinished(view: WebView, url: String?) {
        super.onPageFinished(view, url)
        if (onOpenDemo == null || url?.let { Uri.parse(it).isTrustedEntry() } != true) return
        view.evaluateJavascript(
            """
            (() => {
              if (window.__liuyingDemoSwitchObserver) return;
              const root = document.getElementById('root');
              if (!root) return;
              const addSwitch = () => {
                if (location.hash.split('?')[0] !== '#/settings') return;
                const page = root.querySelector('.settings-page');
                if (!page || page.querySelector('[data-demo-switch]')) return;
                const action = document.createElement('button');
                action.dataset.demoSwitch = '';
                action.className = 'secondary-button';
                action.textContent = '开启演示模式';
                action.type = 'button';
                action.onclick = () => { location.href = 'open-ui-demo'; };
                page.prepend(action);
              };
              window.__liuyingDemoSwitchObserver = new MutationObserver(addSwitch);
              window.__liuyingDemoSwitchObserver.observe(root, {childList:true,subtree:true});
              addSwitch();
            })()
            """.trimIndent(),
            null,
        )
    }

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        val url = request.url
        if (request.isForMainFrame && url.hasTrustedOrigin() &&
            url.encodedPath == "${WEB_ROOT_PATH}open-ui-demo"
        ) {
            onOpenDemo?.invoke()
            return true
        }
        return !url.isTrustedEntry()
    }

    override fun shouldInterceptRequest(
        view: WebView,
        request: WebResourceRequest,
    ): WebResourceResponse? {
        return if (request.url.isTrustedAsset()) {
            assetLoader.shouldInterceptRequest(request.url)
        } else {
            WebResourceResponse(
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

private fun Uri.hasTrustedOrigin(): Boolean {
    return scheme == "https" &&
        host == APP_ASSET_HOST &&
        userInfo == null &&
        port == -1
}

private fun Uri.isTrustedAsset(): Boolean {
    return hasTrustedOrigin() && encodedPath?.startsWith(WEB_ROOT_PATH) == true
}

private fun Uri.isTrustedEntry(): Boolean {
    return hasTrustedOrigin() && encodedPath == "${WEB_ROOT_PATH}index.html"
}
