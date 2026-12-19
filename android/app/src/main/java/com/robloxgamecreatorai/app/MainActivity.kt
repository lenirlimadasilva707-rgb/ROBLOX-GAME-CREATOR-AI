package com.robloxgamecreatorai.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.webkit.DownloadListener
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var baseHost: String = ""

    private val prefs by lazy { getSharedPreferences("creator_ai_prefs", MODE_PRIVATE) }

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = filePathCallback ?: return@registerForActivityResult
            filePathCallback = null
            if (result.resultCode == Activity.RESULT_OK) {
                val data = result.data
                val uris = when {
                    data?.clipData != null -> Array(data.clipData!!.itemCount) { idx ->
                        data.clipData!!.getItemAt(idx).uri
                    }
                    data?.data != null -> arrayOf(data.data!!)
                    else -> null
                }
                callback.onReceiveValue(uris)
            } else {
                callback.onReceiveValue(null)
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val configuredUrl = resolveAppUrl()
        if (configuredUrl.isNullOrBlank()) {
            showUrlSetupScreen()
            return
        }

        launchStudioWebView(configuredUrl)
    }

    private fun resolveAppUrl(): String? {
        val buildUrl = BuildConfig.APP_URL.trim()
        if (buildUrl.startsWith("https://")) return buildUrl
        val saved = prefs.getString("server_url", null)?.trim()
        if (!saved.isNullOrBlank() && saved.startsWith("https://")) return saved
        return null
    }

    private fun showUrlSetupScreen() {
        val pad = (24 * resources.displayMetrics.density).toInt()
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(ContextCompat.getColor(context, R.color.studio_canvas))
            setPadding(pad, pad, pad, pad)
        }

        val title = TextView(this).apply {
            text = getString(R.string.app_name)
            textSize = 22f
            setTextColor(ContextCompat.getColor(context, R.color.studio_ink))
            gravity = Gravity.CENTER
        }

        val subtitle = TextView(this).apply {
            text = "Informe a URL HTTPS onde o backend do ROBLOX GAME CREATOR AI está hospedado."
            textSize = 14f
            setTextColor(ContextCompat.getColor(context, R.color.studio_muted))
            gravity = Gravity.CENTER
            setPadding(0, 16, 0, 32)
        }

        val input = EditText(this).apply {
            hint = "https://seu-app.run.app"
            inputType = android.text.InputType.TYPE_TEXT_VARIATION_URI
            setBackgroundColor(ContextCompat.getColor(context, R.color.white))
            setPadding(28, 24, 28, 24)
        }

        val errorLabel = TextView(this).apply {
            textSize = 12f
            setTextColor(0xFFB91C1C.toInt())
            setPadding(0, 12, 0, 12)
            visibility = View.GONE
        }

        val button = Button(this).apply {
            text = "Conectar ao Estúdio"
            setBackgroundColor(ContextCompat.getColor(context, R.color.studio_blue))
            setTextColor(ContextCompat.getColor(context, R.color.white))
            setOnClickListener {
                val url = input.text.toString().trim()
                if (!url.startsWith("https://")) {
                    errorLabel.text = "Use uma URL segura começando com https://"
                    errorLabel.visibility = View.VISIBLE
                    return@setOnClickListener
                }
                prefs.edit().putString("server_url", url).apply()
                launchStudioWebView(url)
            }
        }

        container.addView(title)
        container.addView(subtitle)
        container.addView(input)
        container.addView(errorLabel)
        container.addView(button)
        setContentView(container)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun launchStudioWebView(targetUrl: String) {
        baseHost = Uri.parse(targetUrl).host ?: ""

        swipeRefresh = SwipeRefreshLayout(this).apply {
            setColorSchemeColors(ContextCompat.getColor(context, R.color.studio_blue))
        }

        webView = WebView(this).apply {
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                allowFileAccess = false
                allowContentAccess = true
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                setSupportMultipleWindows(false)
                mediaPlaybackRequiresUserGesture = true
                userAgentString = "$userAgentString RobloxGameCreatorAI/${BuildConfig.VERSION_NAME}"
            }

            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val uri = request?.url ?: return false
                    val scheme = uri.scheme?.lowercase() ?: return true
                    val host = uri.host?.lowercase() ?: ""

                    // Always open external links (GitHub Releases, Roblox Creator Store, etc.)
                    // in the system browser so Android manages permissions & downloads natively.
                    if (scheme != "https") {
                        return true
                    }
                    if (baseHost.isNotBlank() && host != baseHost.lowercase()) {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                        return true
                    }
                    return false
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    swipeRefresh.isRefreshing = false
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    view: WebView?,
                    callback: ValueCallback<Array<Uri>>?,
                    params: FileChooserParams?
                ): Boolean {
                    filePathCallback?.onReceiveValue(null)
                    filePathCallback = callback
                    return try {
                        val intent = params?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                            type = "image/*"
                            addCategory(Intent.CATEGORY_OPENABLE)
                        }
                        fileChooserLauncher.launch(intent)
                        true
                    } catch (_: Exception) {
                        filePathCallback = null
                        false
                    }
                }
            }

            setDownloadListener(DownloadListener { url, _, _, _, _ ->
                val uri = Uri.parse(url)
                if (uri.scheme?.lowercase() == "https") {
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                }
            })
        }

        swipeRefresh.addView(webView)
        swipeRefresh.setOnRefreshListener { webView.reload() }
        setContentView(swipeRefresh)

        webView.loadUrl(targetUrl)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (::webView.isInitialized && webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }
}
