package com.example.game

import android.annotation.SuppressLint
import android.graphics.Color as AndroidColor
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun ThreeJsGameView(
    viewModel: GameViewModel,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val mainHandler = remember { Handler(Looper.getMainLooper()) }

    val webView = remember {
        WebView(context).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
            setBackgroundColor(AndroidColor.parseColor("#060E18"))
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER

            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                mediaPlaybackRequiresUserGesture = false
                allowFileAccess = false
                allowContentAccess = false
                @Suppress("DEPRECATION")
                allowFileAccessFromFileURLs = false
                @Suppress("DEPRECATION")
                allowUniversalAccessFromFileURLs = false
                cacheMode = WebSettings.LOAD_DEFAULT
                builtInZoomControls = false
                displayZoomControls = false
                setSupportZoom(false)
            }

            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
                    if (consoleMessage != null && consoleMessage.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                        Log.e(
                            "ThreeJsWebView",
                            "${consoleMessage.message()} (${consoleMessage.sourceId()}:${consoleMessage.lineNumber()})",
                        )
                    }
                    return true
                }
            }
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?,
                ): Boolean {
                    val url = request?.url?.toString() ?: return true
                    return !url.startsWith("file:///android_asset/")
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    viewModel.onWebReady()
                }
            }

            addJavascriptInterface(
                object {
                    @JavascriptInterface
                    fun onHudUpdate(json: String) {
                        mainHandler.post { viewModel.onHudJson(json) }
                    }

                    @JavascriptInterface
                    fun onEvent(type: String, value: String) {
                        mainHandler.post { viewModel.onGameEvent(type, value) }
                    }
                },
                "AndroidBridge",
            )

            loadUrl("file:///android_asset/index.html")
        }
    }

    LaunchedEffect(viewModel, webView) {
        viewModel.commands.collect { cmd ->
            val js = when (cmd) {
                is WebCommand.Start ->
                    "window.JetGame && window.JetGame.startGame('${cmd.jetClass.id}','${cmd.arena.id}')"
                WebCommand.Pause ->
                    "window.JetGame && window.JetGame.pauseGame()"
                WebCommand.Resume ->
                    "window.JetGame && window.JetGame.resumeGame()"
                WebCommand.ReturnMenu ->
                    "window.JetGame && window.JetGame.returnToMenu()"
                is WebCommand.SelectJet ->
                    "window.JetGame && window.JetGame.setJetClass('${cmd.jetClass.id}')"
                is WebCommand.SelectArena ->
                    "window.JetGame && window.JetGame.setTheme('${cmd.arena.id}')"
                is WebCommand.Input ->
                    "window.JetGame && window.JetGame.setInput(${cmd.x},${cmd.y})"
                is WebCommand.Boost ->
                    "window.JetGame && window.JetGame.setBoosting(${cmd.active})"
                is WebCommand.ManualFire ->
                    "window.JetGame && window.JetGame.setManualFire(${cmd.active})"
                is WebCommand.AutoFire ->
                    "window.JetGame && window.JetGame.setAutoFire(${cmd.enabled})"
                is WebCommand.Muted ->
                    "window.JetGame && window.JetGame.setMuted(${cmd.muted})"
                WebCommand.FireMissile ->
                    "window.JetGame && window.JetGame.fireMissile()"
                WebCommand.BarrelRoll ->
                    "window.JetGame && window.JetGame.triggerBarrelRoll()"
                is WebCommand.AppActive ->
                    "window.JetGame && window.JetGame.setAppActive(${cmd.active})"
            }
            webView.evaluateJavascript(js, null)
        }
    }

    DisposableEffect(lifecycleOwner, webView) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> {
                    webView.onResume()
                    webView.resumeTimers()
                    viewModel.setAppActive(true)
                }
                Lifecycle.Event.ON_PAUSE -> {
                    viewModel.setAppActive(false)
                    webView.onPause()
                    webView.pauseTimers()
                }
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            webView.stopLoading()
            webView.removeJavascriptInterface("AndroidBridge")
            webView.destroy()
        }
    }

    AndroidView(
        factory = { webView },
        modifier = modifier,
    )
}
