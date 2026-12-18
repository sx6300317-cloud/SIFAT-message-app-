package com.sifat.xr;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/** Shows the web app from inside the APK, with camera access. */
public class MainActivity extends Activity {
    // YouTube only plays inside apps that identify themselves as https://<application id>.
    private static final String HOST = "com.sifat.xr";
    private static final int CAMERA = 1, FILE = 2;
    private WebView web;
    private BrowserLayer browser;
    private ValueCallback<Uri[]> fileResult;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        browser = new BrowserLayer(this);
        FrameLayout root = new FrameLayout(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        root.addView(browser, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        // Only our own page is ever loaded in `web`, so only it can use this.
        web.addJavascriptInterface(new Bridge(), "SifatBrowser");

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                return HOST.equals(url.getHost()) ? local(url.getPath()) : null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Pages inside windows load normally; leaving the app opens the phone's browser.
                if (!request.isForMainFrame() || HOST.equals(request.getUrl().getHost())) return false;
                if ("https".equals(request.getUrl().getScheme())) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, request.getUrl()));
                    } catch (ActivityNotFoundException ignored) {
                        // No browser installed.
                    }
                }
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                // Only our own page may use the camera, never a website shown in a window.
                if (HOST.equals(request.getOrigin().getHost())) {
                    request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                } else {
                    request.deny();
                }
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileResult != null) fileResult.onReceiveValue(null);
                fileResult = callback;
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {
                    startActivityForResult(pick, FILE);
                } catch (ActivityNotFoundException e) {
                    fileResult = null;
                    return false;
                }
                return true;
            }
        });

        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            open();
        } else {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA);
        }
    }

    /** What the app's page may ask the real browser to do. */
    private class Bridge {
        @JavascriptInterface
        public void open(String url) { runOnUiThread(() -> browser.open(url)); }

        @JavascriptInterface
        public void close() { runOnUiThread(() -> browser.close()); }

        @JavascriptInterface
        public void place(String json) { runOnUiThread(() -> browser.place(json)); }

        @JavascriptInterface
        public void touch(String phase, float u, float v) { runOnUiThread(() -> browser.touch(phase, u, v)); }

        @JavascriptInterface
        public void type(String key) { runOnUiThread(() -> browser.type(key)); }

        @JavascriptInterface
        public String url() { return browser.current(); }

        @JavascriptInterface
        public void command(String name) { runOnUiThread(() -> browser.command(name)); }
    }

    private void open() {
        web.loadUrl("https://" + HOST + "/index.html");
    }

    private WebResourceResponse local(String path) {
        if (path.equals("/__clipboard")) {
            // For the Paste button. Other websites cannot read this reply.
            ClipboardManager clips = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
            ClipData clip = clips.getPrimaryClip();
            CharSequence text = clip == null || clip.getItemCount() == 0 ? "" : clip.getItemAt(0).coerceToText(this);
            return new WebResourceResponse("text/plain", "utf-8",
                    new ByteArrayInputStream(text.toString().getBytes(StandardCharsets.UTF_8)));
        }
        String name = path.equals("/") ? "index.html" : path.substring(1);
        String type = name.endsWith(".js") ? "text/javascript"
                : name.endsWith(".css") ? "text/css"
                : name.endsWith(".html") ? "text/html"
                : name.endsWith(".jpg") ? "image/jpeg" : "application/octet-stream";
        try {
            return new WebResourceResponse(type, "utf-8", getAssets().open(name));
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null,
                    new ByteArrayInputStream(new byte[0]));
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        open();
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code == FILE && fileResult != null) {
            fileResult.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileResult = null;
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        // Some mini controllers send "button A/B" keys that web pages never see.
        int code = event.getKeyCode();
        if (code == KeyEvent.KEYCODE_BUTTON_A || code == KeyEvent.KEYCODE_DPAD_CENTER) {
            return web.dispatchKeyEvent(new KeyEvent(event.getAction(), KeyEvent.KEYCODE_ENTER));
        }
        // Controller and Bluetooth keyboard always talk to the app, even while the browser has focus.
        if (code == KeyEvent.KEYCODE_BACK || code == KeyEvent.KEYCODE_VOLUME_UP
                || code == KeyEvent.KEYCODE_VOLUME_DOWN) {
            return super.dispatchKeyEvent(event);
        }
        return web.dispatchKeyEvent(event);
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent event) {
        if ((event.getSource() & android.view.InputDevice.SOURCE_JOYSTICK) == android.view.InputDevice.SOURCE_JOYSTICK) {
            return web.dispatchGenericMotionEvent(event);
        }
        return super.dispatchGenericMotionEvent(event);
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
        browser.pause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        browser.resume();
    }

    @Override
    protected void onDestroy() {
        browser.destroy();
        web.destroy();
        super.onDestroy();
    }
}
