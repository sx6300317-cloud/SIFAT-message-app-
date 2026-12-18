package com.sifat.xr;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.KeyCharacterMap;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.PixelCopy;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * A real browser (the phone's Chrome engine) shown where the app's "Browser" window is.
 * The left eye sees the live page. The right eye sees a copy of it, taken many times a second.
 */
@SuppressLint("ViewConstructor")
public class BrowserLayer extends FrameLayout {
    private int pageW = 1080, pageH = 672;
    private boolean tall = false;
    private volatile String current = "";
    String current() { return current; }

    private final Activity activity;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Holder left;
    private final Mirror right;
    private WebView page;
    private long downTime;
    private boolean shown, twoEyes, copying;
    private String lastUrl = "";
    private final Bitmap[] spare = new Bitmap[2];
    private int spareAt;
    private long lastCopy;

    BrowserLayer(Activity activity) {
        super(activity);
        this.activity = activity;
        left = new Holder(activity);
        right = new Mirror(activity);
        addView(left, new FrameLayout.LayoutParams(-1, -1));
        addView(right, new FrameLayout.LayoutParams(-1, -1));
        setVisibility(View.GONE);
        build();
    }

    private void rebuild() {
        build();
        if (shown && !lastUrl.isEmpty()) page.loadUrl(lastUrl);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void build() {
        page = new WebView(activity) {
            @Override
            public InputConnection onCreateInputConnection(EditorInfo info) {
                return null;    // never open the phone keyboard; the app has its own
            }
        };
        WebSettings s = page.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        // Look like the phone's normal Chrome, so YouTube serves its normal Shorts page.
        s.setUserAgentString(s.getUserAgentString().replace("; wv", "").replaceAll("Version/\\d+\\.\\d+ ", ""));
        page.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView view, boolean dialog, boolean gesture, android.os.Message msg) {
                return false;    // pop-ups must not replace the page
            }
        });
        page.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String scheme = request.getUrl().getScheme();
                if ("intent".equals(scheme)) {        // "open in the YouTube app": stay here instead
                    try {
                        String fallback = android.content.Intent.parseUri(request.getUrl().toString(),
                                android.content.Intent.URI_INTENT_SCHEME).getStringExtra("browser_fallback_url");
                        if (fallback != null && fallback.startsWith("https://")) view.loadUrl(fallback);
                    } catch (Exception ignored) {
                        // Nothing to fall back to.
                    }
                    return true;
                }
                return !"https".equals(scheme) && !"http".equals(scheme);   // no jumping to other apps
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                current = url == null ? "" : url;
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // The page's process ran out of memory or crashed. Start it again instead of closing.
                main.post(() -> {
                    ViewGroup parent = (ViewGroup) page.getParent();
                    if (parent != null) parent.removeView(page);
                    page.destroy();
                    BrowserLayer.this.rebuild();
                });
                return true;
            }
        });

        left.removeAllViews();
        left.addView(page, new FrameLayout.LayoutParams(pageW, pageH));
        page.setPivotX(0);
        page.setPivotY(0);
    }

    private boolean keepPlaying = true;
    private final Runnable keepAlive = new Runnable() {
        @Override
        public void run() {
            if (shown && keepPlaying && getVisibility() == View.VISIBLE) playVisible();
            main.postDelayed(this, 1500);
        }
    };

    void open(String url) {
        main.removeCallbacks(keepAlive);
        main.postDelayed(keepAlive, 1500);     // a stray tap must not leave a reel paused
        if (!url.startsWith("https://")) return;
        shown = true;
        lastUrl = url;
        page.loadUrl(url);
        page.onResume();
    }

    void close() {
        shown = false;
        lastUrl = "";
        setVisibility(View.GONE);
        page.loadUrl("about:blank");    // stops any sound
    }

    /** All positions arrive as fractions of the screen, so screen density does not matter. */
    void place(String json) {
        if (!shown) return;
        try {
            JSONObject o = new JSONObject(json);
            JSONArray eyes = o.getJSONArray("eyes");
            if (!o.getBoolean("visible") || eyes.length() == 0) {
                setVisibility(View.GONE);
                return;
            }
            setVisibility(View.VISIBLE);
            twoEyes = eyes.length() == 2;
            boolean wantTall = o.optBoolean("tall", false);
            if (wantTall != tall) {      // reels are tall, videos are wide: give the page the matching screen shape
                tall = wantTall;
                pageW = tall ? 510 : 1080;
                pageH = tall ? 801 : 672;
                page.setLayoutParams(new FrameLayout.LayoutParams(pageW, pageH));
            }
            JSONObject a = eyes.getJSONObject(0);
            RectF box = rect(a.getJSONArray("box"));
            page.setTranslationX(box.left);
            page.setTranslationY(box.top);
            page.setScaleX(box.width() / pageW);
            page.setScaleY(box.height() / pageH);
            left.clip(rect(a.getJSONArray("lens")), rects(a.getJSONArray("cover")));
            JSONArray dot = o.optJSONArray("dot");
            left.dot(dot == null ? null : new float[]{
                    box.left + (float) dot.getDouble(0) * box.width(),
                    box.top + (float) dot.getDouble(1) * box.height()});
            right.setVisibility(twoEyes ? View.VISIBLE : View.GONE);
            if (twoEyes) {
                JSONObject b = eyes.getJSONObject(1);
                right.clip(rect(b.getJSONArray("lens")), rects(b.getJSONArray("cover")));
                copy(box, rect(b.getJSONArray("box")), rect(a.getJSONArray("lens")));
            }
        } catch (JSONException ignored) {
            // A bad message only means this frame is skipped.
        }
    }

    private void copy(RectF from, RectF to, RectF lens) {
        long now = SystemClock.uptimeMillis();
        if (copying || now - lastCopy < 40 || getWidth() == 0) return;
        RectF seen = new RectF(from);
        if (!seen.intersect(lens) || !seen.intersect(0, 0, getWidth(), getHeight())) return;
        Rect src = new Rect();
        seen.round(src);
        if (src.width() < 2 || src.height() < 2) return;
        spareAt = 1 - spareAt;
        Bitmap bitmap = spare[spareAt];
        if (bitmap == null || bitmap.getWidth() != src.width() || bitmap.getHeight() != src.height()) {
            bitmap = Bitmap.createBitmap(src.width(), src.height(), Bitmap.Config.ARGB_8888);
            spare[spareAt] = bitmap;
        }
        final Bitmap target = bitmap;
        float sx = to.width() / from.width(), sy = to.height() / from.height();
        RectF dst = new RectF(to.left + (src.left - from.left) * sx, to.top + (src.top - from.top) * sy,
                to.left + (src.right - from.left) * sx, to.top + (src.bottom - from.top) * sy);
        int[] origin = new int[2];
        getLocationInWindow(origin);
        src.offset(origin[0], origin[1]);
        copying = true;
        lastCopy = now;
        try {
            PixelCopy.request(activity.getWindow(), src, target, result -> {
                copying = false;
                if (result == PixelCopy.SUCCESS) right.show(target, dst);
            }, main);
        } catch (IllegalArgumentException e) {
            copying = false;
        }
    }

    private RectF rect(JSONArray a) throws JSONException {
        float w = getRootView().getWidth(), h = getRootView().getHeight();
        float x = (float) a.getDouble(0) * w, y = (float) a.getDouble(1) * h;
        return new RectF(x, y, x + (float) a.getDouble(2) * w, y + (float) a.getDouble(3) * h);
    }

    private List<RectF> rects(JSONArray a) throws JSONException {
        List<RectF> out = new ArrayList<>();
        for (int i = 0; i < a.length(); i++) out.add(rect(a.getJSONArray(i)));
        return out;
    }

    /** A pinch acts like a finger on the page: tap to click, drag to scroll. u and v are 0..1. */
    void touch(String phase, float u, float v) {
        long now = SystemClock.uptimeMillis();
        int action = phase.equals("down") ? MotionEvent.ACTION_DOWN
                : phase.equals("move") ? MotionEvent.ACTION_MOVE : MotionEvent.ACTION_UP;
        if (action == MotionEvent.ACTION_DOWN) {
            downTime = now;
            page.requestFocus();
        }
        MotionEvent e = MotionEvent.obtain(downTime, now, action, u * pageW, v * pageH, 0);
        e.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        page.dispatchTouchEvent(e);
        e.recycle();
        if (action == MotionEvent.ACTION_UP) main.postDelayed(this::playVisible, 900);
    }

    void type(String key) {
        page.requestFocus();
        if (key.equals("Enter")) press(KeyEvent.KEYCODE_ENTER);
        else if (key.equals("Backspace")) press(KeyEvent.KEYCODE_DEL);
        else {
            KeyEvent[] events = KeyCharacterMap.load(KeyCharacterMap.VIRTUAL_KEYBOARD).getEvents(key.toCharArray());
            if (events != null) for (KeyEvent e : events) page.dispatchKeyEvent(e);
        }
    }

    private void press(int code) {
        page.dispatchKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, code));
        page.dispatchKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, code));
    }

    void command(String name) {
        if (name.equals("back") && page.canGoBack()) page.goBack();
        else if (name.equals("reload")) page.reload();
        else if (name.equals("keep")) keepPlaying = !keepPlaying;
        else if (name.equals("next")) swipe(true);
        else if (name.equals("prev")) swipe(false);
        else if (name.equals("up")) page.evaluateJavascript("window.scrollBy(0,-350)", null);
        else if (name.equals("down")) page.evaluateJavascript("window.scrollBy(0,350)", null);
    }

    /** A finger swipe with real timing, so the page's own scrolling and autoplay behave normally. */
    private void swipe(boolean next) {
        long start = SystemClock.uptimeMillis();
        float from = next ? 0.78f : 0.22f, to = next ? 0.22f : 0.78f;
        for (int i = 0; i <= 14; i++) {
            final int step = i;
            main.postDelayed(() -> {
                long now = SystemClock.uptimeMillis();
                int action = step == 0 ? MotionEvent.ACTION_DOWN : step == 14 ? MotionEvent.ACTION_UP : MotionEvent.ACTION_MOVE;
                float y = (from + (to - from) * step / 14f) * pageH;
                MotionEvent e = MotionEvent.obtain(start, now, action, pageW / 2f, y, 0);
                e.setSource(InputDevice.SOURCE_TOUCHSCREEN);
                page.dispatchTouchEvent(e);
                e.recycle();
            }, i * 16L);
        }
        main.postDelayed(this::playVisible, 700);
        main.postDelayed(this::playVisible, 1500);
    }

    /** Starts the video that is on screen, if the page left it paused after a swipe. */
    private void playVisible() {
        page.evaluateJavascript("document.querySelectorAll('video').forEach(function(v){var r=v.getBoundingClientRect();"
                + "if(v.paused&&r.height>80&&r.top<innerHeight*0.6&&r.bottom>innerHeight*0.4){v.play().catch(function(){});}})", null);
    }

    void pause() {
        page.onPause();
    }

    void resume() {
        page.onResume();
    }

    void destroy() {
        if (page.getParent() != null) ((ViewGroup) page.getParent()).removeView(page);
        page.destroy();
    }

    /** Keeps the page inside one lens and lets nearer windows cover it. */
    private static class Holder extends FrameLayout {
        private RectF lens;
        private List<RectF> cover = new ArrayList<>();
        private float[] dot;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

        Holder(Context context) {
            super(context);
            setWillNotDraw(false);
        }

        void clip(RectF lens, List<RectF> cover) {
            this.lens = lens;
            this.cover = cover;
            invalidate();
        }

        void dot(float[] dot) {
            this.dot = dot;
        }

        @Override
        protected void dispatchDraw(Canvas canvas) {
            canvas.save();
            if (lens != null) canvas.clipRect(lens);
            for (RectF r : cover) canvas.clipOutRect(r);
            super.dispatchDraw(canvas);
            if (dot != null) {
                paint.setStyle(Paint.Style.FILL);
                paint.setColor(Color.argb(170, 111, 227, 255));
                canvas.drawCircle(dot[0], dot[1], 12, paint);
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(3);
                paint.setColor(Color.WHITE);
                canvas.drawCircle(dot[0], dot[1], 14, paint);
            }
            canvas.restore();
        }
    }

    private static class Mirror extends View {
        private Bitmap bitmap;
        private RectF dst, lens;
        private List<RectF> cover = new ArrayList<>();
        private final Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG);

        Mirror(Context context) {
            super(context);
        }

        void clip(RectF lens, List<RectF> cover) {
            this.lens = lens;
            this.cover = cover;
            invalidate();
        }

        void show(Bitmap bitmap, RectF dst) {
            this.bitmap = bitmap;
            this.dst = dst;
            invalidate();
        }

        @Override
        protected void onDraw(Canvas canvas) {
            if (bitmap == null) return;
            canvas.save();
            if (lens != null) canvas.clipRect(lens);
            for (RectF r : cover) canvas.clipOutRect(r);
            canvas.drawBitmap(bitmap, null, dst, paint);
            canvas.restore();
        }
    }
}
