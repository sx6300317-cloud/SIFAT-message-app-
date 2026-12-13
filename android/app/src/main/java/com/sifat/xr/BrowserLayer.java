package com.sifat.xr;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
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
    private static final int PAGE_W = 1080, PAGE_H = 672;

    private final Activity activity;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Holder left;
    private final Mirror right;
    private final WebView page;
    private long downTime;
    private boolean shown, twoEyes, copying;
    private long lastCopy;

    @SuppressLint("SetJavaScriptEnabled")
    BrowserLayer(Activity activity) {
        super(activity);
        this.activity = activity;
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
        page.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String scheme = request.getUrl().getScheme();
                return !"https".equals(scheme) && !"http".equals(scheme);   // no jumping to other apps
            }
        });

        left = new Holder(activity);
        left.addView(page, new FrameLayout.LayoutParams(PAGE_W, PAGE_H));
        page.setPivotX(0);
        page.setPivotY(0);
        right = new Mirror(activity);
        addView(left, new FrameLayout.LayoutParams(-1, -1));
        addView(right, new FrameLayout.LayoutParams(-1, -1));
        setVisibility(View.GONE);
    }

    void open(String url) {
        if (!url.startsWith("https://")) return;
        shown = true;
        page.loadUrl(url);
        page.onResume();
    }

    void close() {
        shown = false;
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
            JSONObject a = eyes.getJSONObject(0);
            RectF box = rect(a.getJSONArray("box"));
            page.setTranslationX(box.left);
            page.setTranslationY(box.top);
            page.setScaleX(box.width() / PAGE_W);
            page.setScaleY(box.height() / PAGE_H);
            left.clip(rect(a.getJSONArray("lens")), rects(a.getJSONArray("cover")), hand(a.optJSONArray("hand")));
            JSONArray dot = o.optJSONArray("dot");
            left.dot(dot == null ? null : new float[]{
                    box.left + (float) dot.getDouble(0) * box.width(),
                    box.top + (float) dot.getDouble(1) * box.height()});
            right.setVisibility(twoEyes ? View.VISIBLE : View.GONE);
            if (twoEyes) {
                JSONObject b = eyes.getJSONObject(1);
                right.clip(rect(b.getJSONArray("lens")), rects(b.getJSONArray("cover")), hand(b.optJSONArray("hand")));
                copy(box, rect(b.getJSONArray("box")), rect(a.getJSONArray("lens")));
            }
        } catch (JSONException ignored) {
            // A bad message only means this frame is skipped.
        }
    }

    private void copy(RectF from, RectF to, RectF lens) {
        long now = SystemClock.uptimeMillis();
        if (copying || now - lastCopy < 33 || getWidth() == 0) return;
        RectF seen = new RectF(from);
        if (!seen.intersect(lens) || !seen.intersect(0, 0, getWidth(), getHeight())) return;
        Rect src = new Rect();
        seen.round(src);
        if (src.width() < 2 || src.height() < 2) return;
        Bitmap bitmap = Bitmap.createBitmap(src.width(), src.height(), Bitmap.Config.ARGB_8888);
        float sx = to.width() / from.width(), sy = to.height() / from.height();
        RectF dst = new RectF(to.left + (src.left - from.left) * sx, to.top + (src.top - from.top) * sy,
                to.left + (src.right - from.left) * sx, to.top + (src.bottom - from.top) * sy);
        int[] origin = new int[2];
        getLocationInWindow(origin);
        src.offset(origin[0], origin[1]);
        copying = true;
        lastCopy = now;
        try {
            PixelCopy.request(activity.getWindow(), src, bitmap, result -> {
                copying = false;
                if (result == PixelCopy.SUCCESS) right.show(bitmap, dst);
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

    /** The outline of the user's hands: a hole in the page, so the real hand shows through. */
    private Path hand(JSONArray lines) throws JSONException {
        if (lines == null || lines.length() == 0) return null;
        float w = getRootView().getWidth(), h = getRootView().getHeight();
        Paint pen = new Paint();
        pen.setStyle(Paint.Style.STROKE);
        pen.setStrokeCap(Paint.Cap.ROUND);
        Path all = new Path();
        for (int i = 0; i < lines.length(); i++) {
            JSONArray l = lines.getJSONArray(i);
            Path line = new Path(), thick = new Path();
            line.moveTo((float) l.getDouble(0) * w, (float) l.getDouble(1) * h);
            line.lineTo((float) l.getDouble(2) * w, (float) l.getDouble(3) * h);
            pen.setStrokeWidth((float) l.getDouble(4) * w * 2);
            pen.getFillPath(line, thick);
            all.op(thick, Path.Op.UNION);
        }
        return all;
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
        MotionEvent e = MotionEvent.obtain(downTime, now, action, u * PAGE_W, v * PAGE_H, 0);
        e.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        page.dispatchTouchEvent(e);
        e.recycle();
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
        else if (name.equals("up")) page.evaluateJavascript("window.scrollBy(0,-350)", null);
        else if (name.equals("down")) page.evaluateJavascript("window.scrollBy(0,350)", null);
    }

    void pause() {
        page.onPause();
    }

    void resume() {
        page.onResume();
    }

    void destroy() {
        ((ViewGroup) page.getParent()).removeView(page);
        page.destroy();
    }

    /** Keeps the page inside one lens and lets nearer windows cover it. */
    private static class Holder extends FrameLayout {
        private RectF lens;
        private Path hand;
        private List<RectF> cover = new ArrayList<>();
        private float[] dot;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

        Holder(Context context) {
            super(context);
            setWillNotDraw(false);
        }

        void clip(RectF lens, List<RectF> cover, Path hand) {
            this.lens = lens;
            this.cover = cover;
            this.hand = hand;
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
            if (hand != null) canvas.clipOutPath(hand);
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
        private Path hand;
        private List<RectF> cover = new ArrayList<>();
        private final Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG);

        Mirror(Context context) {
            super(context);
        }

        void clip(RectF lens, List<RectF> cover, Path hand) {
            this.lens = lens;
            this.cover = cover;
            this.hand = hand;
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
            if (hand != null) canvas.clipOutPath(hand);
            canvas.drawBitmap(bitmap, null, dst, paint);
            canvas.restore();
        }
    }
}
