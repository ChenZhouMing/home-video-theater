package com.crazee.homevideo.theater.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final String PREFS_NAME = "home_video_tv_prefs";
    private static final String KEY_LAST_HOST = "last_host";
    private static final String KEY_LAST_PORT = "last_port";

    private static final int COLOR_BG = 0xFF0A0B0E;
    private static final int COLOR_SURFACE = 0xFF141720;
    private static final int COLOR_SURFACE_FOCUS = 0xFF232836;
    private static final int COLOR_ACCENT = 0xFFE5A93C;
    private static final int COLOR_ACCENT_DARK = 0xFF0C0D11;
    private static final int COLOR_TEXT = 0xFFF3F4F7;
    private static final int COLOR_MUTED = 0xFFA1A7B5;

    private FrameLayout rootContainer;
    private LinearLayout discoveryView;
    private TextView statusText;
    private ProgressBar progressBar;
    private LinearLayout serverListContainer;
    private Button rescanBtn;
    private Button manualBtn;
    private Button resumeWebBtn;

    private WebView webView;
    private FrameLayout fullscreenContainer;
    private View customFullscreenView;
    private WebChromeClient.CustomViewCallback customViewCallback;

    private DiscoveryManager discoveryManager;
    private SharedPreferences prefs;
    private ServerInfo currentServer;
    private boolean hasAutoOpened = false;
    private long lastBackPressAt = 0;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final List<ServerInfo> foundServers = new ArrayList<>();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        enterImmersiveMode();

        prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        discoveryManager = new DiscoveryManager(this);

        buildUi();
        startDiscovery(true);
    }

    private void enterImmersiveMode() {
        try {
            View decor = getWindow().getDecorView();
            decor.setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            );
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) enterImmersiveMode();
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void buildUi() {
        rootContainer = new FrameLayout(this);
        rootContainer.setBackgroundColor(COLOR_BG);
        setContentView(rootContainer);

        // 1. Hardware-accelerated TV WebView
        webView = new WebView(this);
        webView.setBackgroundColor(COLOR_BG);
        webView.setVisibility(View.GONE);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " HomeVideoTV/1.0");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    mainHandler.post(() -> {
                        showDiscoveryScreen();
                        statusText.setText("无法连接到映室服务，请确认电脑或 Docker 容器正在运行，按确认键重新搜索。");
                    });
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customFullscreenView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customFullscreenView = view;
                customViewCallback = callback;
                fullscreenContainer.addView(view, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                fullscreenContainer.setVisibility(View.VISIBLE);
                webView.setVisibility(View.GONE);
                enterImmersiveMode();
            }

            @Override
            public void onHideCustomView() {
                exitCustomFullscreen();
            }
        });

        rootContainer.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // 2. Fullscreen HTML5 video container
        fullscreenContainer = new FrameLayout(this);
        fullscreenContainer.setBackgroundColor(Color.BLACK);
        fullscreenContainer.setVisibility(View.GONE);
        rootContainer.addView(fullscreenContainer, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // 3. Native TV Service Discovery Screen
        discoveryView = new LinearLayout(this);
        discoveryView.setOrientation(LinearLayout.VERTICAL);
        discoveryView.setGravity(Gravity.CENTER);
        discoveryView.setBackgroundColor(COLOR_BG);
        int padH = dp(56);
        int padV = dp(36);
        discoveryView.setPadding(padH, padV, padH, padV);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setPadding(dp(36), dp(32), dp(36), dp(32));
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(COLOR_SURFACE);
        cardBg.setCornerRadius(dp(18));
        cardBg.setStroke(dp(1), 0x26FFFFFF);
        card.setBackground(cardBg);

        TextView title = new TextView(this);
        title.setText("映室 · 局域网家庭影院");
        title.setTextColor(COLOR_TEXT);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 28);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        card.addView(title);

        TextView fpHint = new TextView(this);
        fpHint.setText("仅自动连接已校验指纹的 home-video 服务（按遥控器菜单键可随时切换服务）");
        fpHint.setTextColor(COLOR_MUTED);
        fpHint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        LinearLayout.LayoutParams fpLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        fpLp.topMargin = dp(8);
        card.addView(fpHint, fpLp);

        LinearLayout statusRow = new LinearLayout(this);
        statusRow.setOrientation(LinearLayout.HORIZONTAL);
        statusRow.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams statusRowLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        statusRowLp.topMargin = dp(24);

        progressBar = new ProgressBar(this);
        progressBar.setIndeterminateTintList(ColorStateList.valueOf(COLOR_ACCENT));
        LinearLayout.LayoutParams pbLp = new LinearLayout.LayoutParams(dp(24), dp(24));
        pbLp.rightMargin = dp(12);
        statusRow.addView(progressBar, pbLp);

        statusText = new TextView(this);
        statusText.setText("正在局域网发现映室服务...");
        statusText.setTextColor(COLOR_TEXT);
        statusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        statusRow.addView(statusText);
        card.addView(statusRow, statusRowLp);

        ScrollView scrollView = new ScrollView(this);
        LinearLayout.LayoutParams scrollLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        scrollLp.topMargin = dp(20);
        serverListContainer = new LinearLayout(this);
        serverListContainer.setOrientation(LinearLayout.VERTICAL);
        scrollView.addView(serverListContainer);
        card.addView(scrollView, scrollLp);

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams btnRowLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        btnRowLp.topMargin = dp(26);

        rescanBtn = createTvButton("重新搜索服务", true);
        rescanBtn.setOnClickListener(v -> startDiscovery(true));
        btnRow.addView(rescanBtn);

        manualBtn = createTvButton("手动输入地址", false);
        LinearLayout.LayoutParams manualLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        manualLp.leftMargin = dp(14);
        manualBtn.setOnClickListener(v -> showManualAddressDialog());
        btnRow.addView(manualBtn, manualLp);

        resumeWebBtn = createTvButton("返回当前播放", false);
        resumeWebBtn.setVisibility(View.GONE);
        LinearLayout.LayoutParams resumeLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        resumeLp.leftMargin = dp(14);
        resumeWebBtn.setOnClickListener(v -> showWebViewScreen());
        btnRow.addView(resumeWebBtn, resumeLp);

        card.addView(btnRow, btnRowLp);

        LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(dp(760), ViewGroup.LayoutParams.WRAP_CONTENT);
        discoveryView.addView(card, cardLp);

        rootContainer.addView(discoveryView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private Button createTvButton(String text, boolean primary) {
        Button btn = new Button(this);
        btn.setText(text);
        btn.setAllCaps(false);
        btn.setFocusable(true);
        btn.setFocusableInTouchMode(true);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        btn.setTypeface(primary ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
        btn.setTextColor(primary ? COLOR_ACCENT_DARK : COLOR_TEXT);
        btn.setPadding(dp(22), dp(12), dp(22), dp(12));

        GradientDrawable normal = new GradientDrawable();
        normal.setColor(primary ? COLOR_ACCENT : 0xFF1D2230);
        normal.setCornerRadius(dp(10));
        normal.setStroke(dp(2), primary ? COLOR_ACCENT : 0x22FFFFFF);

        GradientDrawable focused = new GradientDrawable();
        focused.setColor(primary ? 0xFFF3C368 : COLOR_SURFACE_FOCUS);
        focused.setCornerRadius(dp(10));
        focused.setStroke(dp(3), COLOR_ACCENT);

        StateListDrawable bg = new StateListDrawable();
        bg.addState(new int[]{android.R.attr.state_focused}, focused);
        bg.addState(new int[]{android.R.attr.state_pressed}, focused);
        bg.addState(new int[]{}, normal);
        btn.setBackground(bg);
        return btn;
    }

    private void startDiscovery(boolean autoOpenFirst) {
        hasAutoOpened = false;
        foundServers.clear();
        serverListContainer.removeAllViews();
        progressBar.setVisibility(View.VISIBLE);
        statusText.setText("正在局域网搜索映室服务...");
        showDiscoveryScreen();

        String lastHost = prefs.getString(KEY_LAST_HOST, null);
        int lastPort = prefs.getInt(KEY_LAST_PORT, DiscoveryManager.DEFAULT_HTTP_PORT);

        discoveryManager.startDiscovery(lastHost, lastPort, autoOpenFirst, new DiscoveryManager.Callback() {
            @Override
            public void onStatus(String message) {
                statusText.setText(message);
            }

            @Override
            public void onServerDiscovered(ServerInfo server) {
                foundServers.add(server);
                addServerItemView(server);
                if (autoOpenFirst && !hasAutoOpened) {
                    hasAutoOpened = true;
                    statusText.setText("已验证发现：" + server.name + " (" + server.host + ":" + server.port + ")，正在打开...");
                    mainHandler.postDelayed(() -> openServer(server), 250);
                }
            }

            @Override
            public void onDiscoveryFinished(List<ServerInfo> servers) {
                progressBar.setVisibility(View.GONE);
                if (servers.isEmpty()) {
                    statusText.setText("未在局域网内发现 home-video 服务。请确认电视与主机在同一 Wi-Fi，且服务端口 3000 已放行。");
                    rescanBtn.requestFocus();
                } else if (!hasAutoOpened) {
                    statusText.setText("已发现 " + servers.size() + " 个已校验的映室服务，请选择连接：");
                    if (serverListContainer.getChildCount() > 0) {
                        serverListContainer.getChildAt(0).requestFocus();
                    }
                }
            }
        });
    }

    private void addServerItemView(ServerInfo server) {
        Button item = createTvButton(
                server.name + "   ·   " + server.host + ":" + server.port
                        + "   (" + server.via + (server.videoCount > 0 ? " · " + server.videoCount + " 个视频" : "") + ")",
                false
        );
        item.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(10);
        item.setOnClickListener(v -> openServer(server));
        serverListContainer.addView(item, lp);
    }

    private void openServer(ServerInfo server) {
        discoveryManager.stop();
        currentServer = server;
        prefs.edit()
                .putString(KEY_LAST_HOST, server.host)
                .putInt(KEY_LAST_PORT, server.port)
                .apply();

        resumeWebBtn.setVisibility(View.VISIBLE);
        showWebViewScreen();
        webView.loadUrl(server.getTvUrl());
    }

    private void showDiscoveryScreen() {
        exitCustomFullscreen();
        webView.setVisibility(View.GONE);
        discoveryView.setVisibility(View.VISIBLE);
        resumeWebBtn.setVisibility(currentServer != null ? View.VISIBLE : View.GONE);
    }

    private void showWebViewScreen() {
        discoveryView.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
        webView.requestFocus();
    }

    private void showManualAddressDialog() {
        EditText input = new EditText(this);
        String savedHost = prefs.getString(KEY_LAST_HOST, "");
        int savedPort = prefs.getInt(KEY_LAST_PORT, DiscoveryManager.DEFAULT_HTTP_PORT);
        if (!savedHost.isEmpty()) {
            input.setText(savedHost + ":" + savedPort);
        }
        input.setHint("例如 192.168.1.100:3000");
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setSingleLine(true);

        new AlertDialog.Builder(this)
                .setTitle("手动输入映室服务地址")
                .setMessage("输入后会先通过 /api/discover 校验是否为 home-video 服务")
                .setView(input)
                .setPositiveButton("校验并连接", (dialog, which) -> {
                    String raw = input.getText().toString().trim()
                            .replace("http://", "")
                            .replace("https://", "");
                    int slash = raw.indexOf('/');
                    if (slash >= 0) raw = raw.substring(0, slash);

                    String host = raw;
                    int port = DiscoveryManager.DEFAULT_HTTP_PORT;
                    int colon = raw.lastIndexOf(':');
                    if (colon > 0) {
                        host = raw.substring(0, colon);
                        try {
                            port = Integer.parseInt(raw.substring(colon + 1));
                        } catch (NumberFormatException ignored) {
                        }
                    }

                    final String fHost = host;
                    final int fPort = port;
                    progressBar.setVisibility(View.VISIBLE);
                    statusText.setText("正在校验 " + fHost + ":" + fPort + " 的服务指纹...");
                    Executors.newSingleThreadExecutor().execute(() -> {
                        ServerInfo verified = DiscoveryManager.verifyHttpDiscover(fHost, fPort, "手动校验", 1200);
                        mainHandler.post(() -> {
                            progressBar.setVisibility(View.GONE);
                            if (verified != null) {
                                openServer(verified);
                            } else {
                                statusText.setText("校验未通过：" + fHost + ":" + fPort + " 不是 home-video 服务或无法访问。");
                                Toast.makeText(this, "未通过 home-video 身份指纹校验", Toast.LENGTH_LONG).show();
                            }
                        });
                    });
                })
                .setNegativeButton("取消", null)
                .show();
    }

    private void exitCustomFullscreen() {
        if (customFullscreenView == null) return;
        fullscreenContainer.removeView(customFullscreenView);
        fullscreenContainer.setVisibility(View.GONE);
        customFullscreenView = null;
        if (customViewCallback != null) {
            try {
                customViewCallback.onCustomViewHidden();
            } catch (Exception ignored) {
            }
            customViewCallback = null;
        }
        if (discoveryView.getVisibility() != View.VISIBLE) {
            webView.setVisibility(View.VISIBLE);
            webView.requestFocus();
        }
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_MENU) {
            if (discoveryView.getVisibility() == View.VISIBLE && currentServer != null) {
                showWebViewScreen();
            } else {
                startDiscovery(false);
            }
            return true;
        }

        if (keyCode == KeyEvent.KEYCODE_BACK) {
            if (customFullscreenView != null) {
                exitCustomFullscreen();
                return true;
            }
            if (webView.getVisibility() == View.VISIBLE) {
                webView.evaluateJavascript(
                        "(function(){return window.__handleTvBack ? window.__handleTvBack() : false;})()",
                        result -> {
                            if ("true".equals(result)) {
                                return;
                            }
                            long now = System.currentTimeMillis();
                            if (now - lastBackPressAt < 2000) {
                                finish();
                            } else {
                                lastBackPressAt = now;
                                Toast.makeText(this, "再按一次返回键退出映室（按菜单键可切换服务器）", Toast.LENGTH_SHORT).show();
                            }
                        }
                );
                return true;
            }
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        discoveryManager.stop();
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}
