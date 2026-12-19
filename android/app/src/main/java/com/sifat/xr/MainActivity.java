package com.sifat.xr;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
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
    private final BrowserLayer[] browsers = new BrowserLayer[2];   // two pages can be open side by side
    private ValueCallback<Uri[]> fileResult;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        for (int i = 0; i < browsers.length; i++) browsers[i] = new BrowserLayer(this);
        FrameLayout root = new FrameLayout(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        for (BrowserLayer b : browsers) root.addView(b, new FrameLayout.LayoutParams(-1, -1));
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
        private BrowserLayer at(int slot) { return browsers[Math.max(0, Math.min(browsers.length - 1, slot))]; }

        @JavascriptInterface
        public void open(int slot, String url) { runOnUiThread(() -> at(slot).open(url)); }

        @JavascriptInterface
        public void close(int slot) { runOnUiThread(() -> at(slot).close()); }

        @JavascriptInterface
        public void place(int slot, String json) { runOnUiThread(() -> at(slot).place(json)); }

        @JavascriptInterface
        public void touch(int slot, String phase, float u, float v) { runOnUiThread(() -> at(slot).touch(phase, u, v)); }

        @JavascriptInterface
        public void type(int slot, String key) { runOnUiThread(() -> at(slot).type(key)); }

        /** Every app on the phone that has a launcher icon: [{p: package, l: name, i: small png as base64}]. */
        @JavascriptInterface
        public String apps() {
            JSONArray out = new JSONArray();
            try {
                PackageManager pm = getPackageManager();
                Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
                List<ResolveInfo> found = new ArrayList<>(pm.queryIntentActivities(main, 0));
                Collections.sort(found, (a, b) -> a.loadLabel(pm).toString().compareToIgnoreCase(b.loadLabel(pm).toString()));
                for (ResolveInfo r : found) {
                    String pkg = r.activityInfo.packageName;
                    if (pkg.equals(getPackageName())) continue;
                    Drawable d = r.loadIcon(pm);
                    Bitmap bmp = Bitmap.createBitmap(72, 72, Bitmap.Config.ARGB_8888);
                    Canvas c = new Canvas(bmp);
                    d.setBounds(0, 0, 72, 72);
                    d.draw(c);
                    ByteArrayOutputStream png = new ByteArrayOutputStream();
                    bmp.compress(Bitmap.CompressFormat.PNG, 90, png);
                    out.put(new JSONObject().put("p", pkg).put("l", r.loadLabel(pm).toString())
                            .put("i", Base64.encodeToString(png.toByteArray(), Base64.NO_WRAP)));
                }
            } catch (Exception ignored) {
                // Return what we have.
            }
            return out.toString();
        }

        /** Opens another app. This leaves the VR view until the person comes back. */
        @JavascriptInterface
        public void launch(String pkg) {
            runOnUiThread(() -> {
                Intent i = getPackageManager().getLaunchIntentForPackage(pkg);
                if (i != null) startActivity(i);
            });
        }

        @JavascriptInterface
        public String url(int slot) { return at(slot).current(); }

        @JavascriptInterface
        public void command(int slot, String name) { runOnUiThread(() -> at(slot).command(name)); }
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
        for (BrowserLayer b : browsers) b.pause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        for (BrowserLayer b : browsers) b.resume();
    }

    @Override
    protected void onDestroy() {
        for (BrowserLayer b : browsers) b.destroy();
        web.destroy();
        super.onDestroy();
    }
}
