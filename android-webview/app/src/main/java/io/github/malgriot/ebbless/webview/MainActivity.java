package io.github.malgriot.ebbless.webview;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.IBinder;
import android.os.Message;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.security.SecureRandom;
import java.util.ArrayList;

/**
 * EBBLESS in its own window: a WebView on the site, so recents shows EBBLESS
 * and not the browser (the TWA could not do that). Google sign-in refuses to
 * run in a WebView, so it happens in the real browser (desktop/signin.html,
 * same page the Mac app uses) and comes back on an ebbless:// link carrying a
 * one-time state this activity handed out.
 */
public class MainActivity extends Activity {
    private static final String HOME = "https://malgriot.github.io/EBBLESS/index.html";
    private static final String SIGNIN_URL = "https://malgriot.github.io/EBBLESS/desktop/signin.html";
    private static final long SIGNIN_TTL_MS = 10 * 60 * 1000;

    private WebView web;
    private volatile WavePeaks wavePeaks;
    /** #755: pauses the page for calls, other apps' audio and a headphone or Bluetooth disconnect. */
    private volatile AudioInterrupts interrupts;
    /** Handle of the registered ad-skip document-start script, so a kill-switch flip can remove or re-add it. */
    private androidx.webkit.ScriptHandler adScript;
    /** version:hash of the rules the registered script was built from; a new live pair rebuilds the handler. */
    private String adScriptSig = "";
    /** True once the live page differs from the copy this launch is showing; the page asks (pageUpdated) and offers a Refresh. */
    private volatile boolean pageStale;
    private String pendingState;
    private long pendingAt;
    /** #746: a music link opened with or shared to EBBLESS, held until the page's hook takes it (a cold start waits for the page to load). */
    private String pendingLink;

    /** A WebView that never tells the page it was hidden, so audio and timers keep going. */
    private static class KeepAliveWebView extends WebView {
        KeepAliveWebView(Activity a) { super(a); }
        @Override protected void onWindowVisibilityChanged(int visibility) {
            if (visibility != View.GONE) super.onWindowVisibilityChanged(View.VISIBLE);
        }
    }

    private int insetTopDp, insetBottomDp;

    /** #717: draw behind the status bar, camera cutout and nav bar; the page gets the bar heights as --native-t/--native-b and pads its own controls. */
    private void goEdgeToEdge() {
        android.view.Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) w.setDecorFitsSystemWindows(false);
        else root.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        w.setStatusBarColor(0);
        w.setNavigationBarColor(0);
        if (Build.VERSION.SDK_INT >= 28) w.getAttributes().layoutInDisplayCutoutMode = android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        root.setOnApplyWindowInsetsListener((v, ins) -> {
            float d = getResources().getDisplayMetrics().density;
            insetTopDp = Math.round(ins.getSystemWindowInsetTop() / d);
            insetBottomDp = Math.round(ins.getSystemWindowInsetBottom() / d);
            pushInsets();
            return ins;
        });
    }

    void pushInsets() {
        if (web != null) web.evaluateJavascript("window.__ebbInsets&&__ebbInsets(" + insetTopDp + "," + insetBottomDp + ")", null);
    }

    private FrameLayout root;
    private boolean recoveredLaunch;
    private NativeSplash splash;
    private volatile boolean splashHolding;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0 || adbOn());   // inspectable only while the phone's USB debugging is on
        root = new FrameLayout(this);
        root.setBackgroundColor(0xFF000000);
        setContentView(root);
        goEdgeToEdge();
        connectWatchdog();
        recoveredLaunch = getIntent() != null && getIntent().getBooleanExtra("recovered", false);
        registerScreenReceiver();
        // The splash only shows on the first launch after the app was updated; otherwise the player is first (the page can still show its own splash after a site update).
        boolean appUpdated = false;
        try {
            android.content.SharedPreferences sp = getSharedPreferences("ebb", MODE_PRIVATE);
            @SuppressWarnings("deprecation") long vc = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            appUpdated = sp.getLong("splashVersionCode", 0) != vc;
            sp.edit().putLong("splashVersionCode", vc).apply();
        } catch (Exception ignored) { appUpdated = true; }
        if (b == null && !recoveredLaunch && appUpdated) {
            // Cold start after an update: the splash is native, so it is on screen at once and the (slow) web view is built after the first frame.
            String override = getSharedPreferences("ebb", MODE_PRIVATE).getString("accentOverride", "");
            splash = new NativeSplash(this, new NativeSplash.Listener() {
                @Override public void onEco(boolean on) {
                    if (web != null) web.evaluateJavascript("window.ebbSetEco&&ebbSetEco(" + on + ")", null);   // the page applies it and reports back through EbbNative.eco
                    getSharedPreferences("ebb", MODE_PRIVATE).edit().putBoolean("eco", on).apply();
                }
                @Override public void onChoose(int mode) {
                    Updater.holdForEnter = false;
                    Updater.runPending(MainActivity.this);   // an update that needs a tap installs with this Enter press
                    if (web == null) return;
                    web.evaluateJavascript("window.__ebbNativeChose=true;(function(){var x=document.getElementById('" + (mode == NativeSplash.MODE_TUTORIAL ? "splashPlayTutorial" : mode == NativeSplash.MODE_RESUME ? "splashPlayNow" : "splashSkipTutorial") + "');if(x)x.click();})()", null);
                }
                @Override public void onRevealed() { root.postDelayed(MainActivity.this::startWebOnce, 400); }
                @Override public void onFinished() { splashDone(); }
            }, override);
            splashHolding = true;
            Updater.holdForEnter = true;
            Updater.probe(this, ver -> { if (splash != null) splash.showUpdate(ver); });   // a newer app: the splash offers an Update button
            root.addView(splash, new FrameLayout.LayoutParams(-1, -1));
            root.postDelayed(() -> {   // never trap the user behind a splash whose page never came up (a ready page waits for the visitor as long as it takes)
                if (splash != null && splash.dropIfStuck() && web != null)
                    web.evaluateJavascript("(function(){var s=document.getElementById('splash');if(s)s.classList.add('is-hidden');})()", null);
            }, 25000);
            // building the WebView blocks this thread for a moment: wait until the splash video is up (or 2.5s) before starting it
            root.postDelayed(this::startWebOnce, 2500);
        } else {
            initWeb(b);
        }
    }

    private boolean webStarted;

    private void startWebOnce() {
        if (webStarted || isFinishing()) return;
        webStarted = true;
        initWeb(null);
    }

    /**
     * Screen off: the page hides everything visual so the browser can free its graphics memory (158 MB on a 2.8 GB phone,
     * which is what got the app killed in the long soak). The playback decks keep running. Screen on: everything comes back.
     */
    private final android.content.BroadcastReceiver screenReceiver = new android.content.BroadcastReceiver() {
        @Override public void onReceive(android.content.Context c, Intent i) {
            if (web == null || i == null) return;
            boolean on = Intent.ACTION_SCREEN_ON.equals(i.getAction());
            if (!on) voiceTeardown(true);   // a mic left listening ends when the screen goes off
            web.evaluateJavascript("window.__ebbScreen&&__ebbScreen(" + on + ")", null);
        }
    };

    private boolean adbOn() {
        try { return android.provider.Settings.Global.getInt(getContentResolver(), android.provider.Settings.Global.ADB_ENABLED, 0) == 1; }
        catch (Exception e) { return false; }
    }

    private android.os.Messenger watchdog;
    private boolean lastPlaying;
    private final android.os.Messenger selfMessenger = new android.os.Messenger(new android.os.Handler(android.os.Looper.getMainLooper()));
    private final android.content.ServiceConnection watchdogConn = new android.content.ServiceConnection() {
        @Override public void onServiceConnected(android.content.ComponentName n, IBinder b) {
            watchdog = new android.os.Messenger(b);
            try {
                android.os.Message hello = android.os.Message.obtain(null, WatchdogService.MSG_HELLO);
                hello.replyTo = selfMessenger;   // its binder dies with this process
                watchdog.send(hello);
                tellWatchdog(lastPlaying);
            } catch (Exception ignored) {}
        }
        @Override public void onServiceDisconnected(android.content.ComponentName n) { watchdog = null; }
    };

    /** Start the watchdog (its own process, foreground) and connect to it. */
    private void connectWatchdog() {
        try {
            Intent i = new Intent(this, WatchdogService.class);
            startForegroundService(i);
            bindService(i, watchdogConn, BIND_AUTO_CREATE);
        } catch (Exception ignored) {}
    }

    private void tellWatchdog(boolean playing) {
        lastPlaying = playing;
        if (watchdog == null) return;
        try { watchdog.send(android.os.Message.obtain(null, WatchdogService.MSG_PLAYING, playing ? 1 : 0, 0)); } catch (Exception ignored) {}
    }

    private void registerScreenReceiver() {
        android.content.IntentFilter f = new android.content.IntentFilter(Intent.ACTION_SCREEN_OFF);
        f.addAction(Intent.ACTION_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(screenReceiver, f, android.content.Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(screenReceiver, f);
    }

    private boolean updateCheckedOnLoad;

    @Override protected void onResume() {
        super.onResume();
        if (web != null) AdBlock.refreshRemote(this, () -> runOnUiThread(() -> syncAdScript())); // hourly at most
        final boolean onLoad = !updateCheckedOnLoad;   // first resume of this launch: look for a newer app at once and install it on load
        updateCheckedOnLoad = true;
        root.postDelayed(() -> Updater.check(this, onLoad), onLoad ? 3000 : 15000);   // later resumes: at most once an hour, after the app has settled
        if (web != null) web.evaluateJavascript("window.__ebbScreen&&__ebbScreen(true)", null);   // never leave the page in lightweight mode while it is on screen
    }

    /** #667: the page says a video song is playing; leaving the app then shrinks the video into a Picture-in-Picture window. */
    private volatile boolean videoPip = false;

    @Override protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (!videoPip || Build.VERSION.SDK_INT < 26) return;
        try {
            enterPictureInPictureMode(new android.app.PictureInPictureParams.Builder()
                .setAspectRatio(new android.util.Rational(16, 9)).build());
        } catch (Exception ignored) {}
    }

    @Override public void onPictureInPictureModeChanged(boolean in, android.content.res.Configuration cfg) {
        super.onPictureInPictureModeChanged(in, cfg);
        if (web != null) web.evaluateJavascript("window.__ebbPip&&__ebbPip(" + in + ")", null);
    }

    // Volume key double-tap (#709): down pauses; up plays when paused, skips when playing. A single press still changes the volume.
    private volatile boolean pagePlaying;
    private int lastVolKey;
    private long lastVolAt;
    @Override public boolean dispatchKeyEvent(android.view.KeyEvent e) {
        int k = e.getKeyCode();
        if ((k == android.view.KeyEvent.KEYCODE_VOLUME_UP || k == android.view.KeyEvent.KEYCODE_VOLUME_DOWN) && e.getAction() == android.view.KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0 && web != null) {
            long now = e.getEventTime();
            boolean up = k == android.view.KeyEvent.KEYCODE_VOLUME_UP;
            boolean dbl = lastVolKey == k && now - lastVolAt < 350;
            lastVolKey = dbl ? 0 : k; lastVolAt = now;   // a third press starts a fresh pair
            // down only acts while playing (pause); when paused a double down is just two volume steps
            if (dbl && (up || pagePlaying)) {
                try {   // the first press already moved the volume; take that step back so the gesture leaves it unchanged
                    android.media.AudioManager am = (android.media.AudioManager) getSystemService(android.content.Context.AUDIO_SERVICE);
                    if (am != null) am.adjustStreamVolume(android.media.AudioManager.STREAM_MUSIC, up ? android.media.AudioManager.ADJUST_LOWER : android.media.AudioManager.ADJUST_RAISE, 0);
                } catch (Throwable t) {}
                String action = up ? (pagePlaying ? "next" : "play") : "pause";
                web.evaluateJavascript("window.__ebbMediaAction&&__ebbMediaAction(" + JSONObject.quote(action) + ")", null);
                return true;
            }
        }
        boolean r = super.dispatchKeyEvent(e);
        if ((k == android.view.KeyEvent.KEYCODE_VOLUME_UP || k == android.view.KeyEvent.KEYCODE_VOLUME_DOWN) && e.getAction() == android.view.KeyEvent.ACTION_UP && web != null)
            web.postDelayed(() -> web.evaluateJavascript("window.__ebbVolChanged&&__ebbVolChanged()", null), 200);   // #787: page re-checks for volume 0 after the system applies the key
        return r;
    }

    @Override protected void onStop() {
        voiceTeardown(true);
        super.onStop();
    }

    private static final int FILE_CHOOSER = 621;
    private ValueCallback<Uri[]> fileChosen;   // must always be answered, or the page's file input stays dead

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code != FILE_CHOOSER) { super.onActivityResult(code, result, data); return; }
        ValueCallback<Uri[]> done = fileChosen;
        fileChosen = null;
        if (done == null) return;
        java.util.ArrayList<Uri> picked = new java.util.ArrayList<>();
        if (result == RESULT_OK && data != null) {
            android.content.ClipData many = data.getClipData();   // more than one file comes here, not in getData()
            if (many != null) for (int i = 0; i < many.getItemCount(); i++) picked.add(many.getItemAt(i).getUri());
            else picked.add(data.getData());
        }
        // content: only, so nothing can hand the page a file path from inside the app's own storage
        picked.removeIf(u -> u == null || !"content".equals(u.getScheme()));
        done.onReceiveValue(picked.isEmpty() ? null : picked.toArray(new Uri[0]));
    }

    @Override protected void onDestroy() {
        voiceTeardown(false);
        PlaybackService.sink = null;
        if (interrupts != null) { interrupts.release(); interrupts = null; }
        try { unregisterReceiver(screenReceiver); } catch (Exception ignored) {}
        super.onDestroy();
    }


    // ---- Voice DJ (#553): native speech recognition. All of this runs on the main thread; no audio is recorded or stored here. ----
    private static final int REQ_RECORD_AUDIO = 553;
    private SpeechRecognizer recognizer;
    /** Id of the session currently listening, or null. */
    private String voiceId;
    /** Id waiting on the RECORD_AUDIO permission prompt. */
    private String voicePendingId;
    /** Watchdogs: end a session that never ends on its own. Every callback is removed on result, error, stop, cancel and destroy. */
    private final Handler voiceHandler = new Handler(Looper.getMainLooper());
    private static final long VOICE_HARD_MS = 12000;     // no final/end this long after start: stopListening()
    private static final long VOICE_QUIET_MS = 7000;     // nothing heard at all this long after start: quiet nomatch
    private static final long VOICE_STOP_GRACE_MS = 3000; // stopListening() produced nothing: tear down

    private void voiceEmit(String id, String kind, String text) {
        if (web == null || id == null) return;
        web.evaluateJavascript("window.__ebbSpeech&&__ebbSpeech(" + JSONObject.quote(id) + "," + JSONObject.quote(kind) + "," + JSONObject.quote(text == null ? "" : text) + ")", null);
    }

    /** Drops the recognizer. emitEnd tells the page its session ended (skipped when the activity is going away). */
    private void voiceTeardown(boolean emitEnd) {
        String id = voiceId;
        voiceId = null;
        voicePendingId = null;
        voiceHandler.removeCallbacksAndMessages(null);
        if (recognizer != null) {
            try { recognizer.setRecognitionListener(null); } catch (Throwable ignored) {}
            try { recognizer.cancel(); } catch (Throwable ignored) {}
            try { recognizer.destroy(); } catch (Throwable ignored) {}
            recognizer = null;
        }
        if (emitEnd && id != null) voiceEmit(id, "end", "");
    }

    private void voiceListen(String id) {
        if (id == null) return;
        // only one session at a time: a new one ends the old one
        if (voiceId != null || recognizer != null) voiceTeardown(true);
        if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            voicePendingId = id;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_RECORD_AUDIO);
            return;
        }
        voiceStart(id);
    }

    @Override public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code != REQ_RECORD_AUDIO) return;
        String id = voicePendingId;
        voicePendingId = null;
        if (id == null) return;
        if (results != null && results.length > 0 && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED) voiceStart(id);
        else { voiceEmit(id, "error:permission", ""); voiceEmit(id, "end", ""); }
    }

    private void voiceStart(final String id) {
        try {
            if (!SpeechRecognizer.isRecognitionAvailable(this)) { voiceEmit(id, "error:unavailable", ""); voiceEmit(id, "end", ""); return; }
            voiceId = id;
            recognizer = SpeechRecognizer.createSpeechRecognizer(this);
            recognizer.setRecognitionListener(new RecognitionListener() {
                private boolean got;
                private boolean heard;
                private boolean live() { return id.equals(voiceId); }
                @Override public void onReadyForSpeech(Bundle p) {
                    if (!live()) return;
                    voiceEmit(id, "start", "");
                    voiceHandler.removeCallbacksAndMessages(null);
                    voiceHandler.postDelayed(() -> { if (id.equals(voiceId)) voiceStop(id); }, VOICE_HARD_MS);
                    voiceHandler.postDelayed(() -> { if (id.equals(voiceId) && !heard) voiceFinish(id, "error:nomatch"); }, VOICE_QUIET_MS);
                }
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rms) {}
                @Override public void onBufferReceived(byte[] buf) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onEvent(int type, Bundle p) {}
                @Override public void onPartialResults(Bundle p) {
                    if (!live()) return;
                    ArrayList<String> r = p == null ? null : p.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (r != null && !r.isEmpty()) { heard = true; voiceEmit(id, "partial", r.get(0)); }
                }
                @Override public void onResults(Bundle p) {
                    if (!live()) return;
                    ArrayList<String> r = p == null ? null : p.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (r != null && !r.isEmpty()) { got = true; voiceEmit(id, "final", r.get(0)); }
                    voiceFinish(id, got ? null : "error:nomatch");
                }
                @Override public void onError(int err) {
                    if (!live()) return;
                    String kind;
                    switch (err) {
                        case SpeechRecognizer.ERROR_NO_MATCH:
                        case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: kind = "error:nomatch"; break;
                        case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: kind = "error:permission"; break;
                        case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: kind = "error:busy"; break;
                        case SpeechRecognizer.ERROR_NETWORK:
                        case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: kind = "error:network"; break;
                        case SpeechRecognizer.ERROR_AUDIO: kind = "error:audio"; break;
                        case SpeechRecognizer.ERROR_CLIENT: kind = "error:aborted"; break;
                        default: kind = "error:" + err; break;
                    }
                    voiceFinish(id, kind);
                }
            });
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, java.util.Locale.getDefault().toLanguageTag());
            i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            // end soon after the user stops talking (some OEM recognizers ignore these)
            i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L);
            i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1200L);
            i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 800L);
            i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
            recognizer.startListening(i);
        } catch (Throwable t) {
            voiceTeardown(false);
            voiceEmit(id, "error:unavailable", "");
            voiceEmit(id, "end", "");
        }
    }

    /** Ends the session after a result or error: report it (kind may be null), say "end", free the recognizer. */
    private void voiceFinish(String id, String kind) {
        voiceHandler.removeCallbacksAndMessages(null);
        if (kind != null) voiceEmit(id, kind, "");
        voiceEmit(id, "end", "");
        voiceId = null;
        if (recognizer != null) {
            try { recognizer.setRecognitionListener(null); } catch (Throwable ignored) {}
            try { recognizer.destroy(); } catch (Throwable ignored) {}
            recognizer = null;
        }
    }

    private void voiceStop(String id) {
        if (id == null || !id.equals(voiceId) || recognizer == null) return;
        voiceHandler.removeCallbacksAndMessages(null);
        try { recognizer.stopListening(); } catch (Throwable t) { voiceTeardown(true); return; }
        // if stopping yields no result or end, do not hang
        voiceHandler.postDelayed(() -> { if (id.equals(voiceId)) voiceTeardown(true); }, VOICE_STOP_GRACE_MS);
    }

    private void voiceCancel(String id) {
        if (id == null) return;
        if (id.equals(voicePendingId)) { voicePendingId = null; voiceEmit(id, "end", ""); return; }
        if (id.equals(voiceId)) voiceTeardown(true);
    }

    /**
     * OnePlus / OxygenOS (and most other Chinese-OEM Android builds) stop a backgrounded app's audio and kill it, notification and all,
     * unless it is exempt from battery optimization. Ask the first time music plays in a launch: the system's own "Allow EBBLESS to always
     * run in the background?" dialog, one tap. Up to 3 launches in total, so a tap that missed (or a Deny) gets a second chance but is not nagged.
     */
    private boolean batteryAskedThisRun;

    private void askBatteryExemption() {
        try {
            android.content.SharedPreferences prefs = getSharedPreferences("ebb", MODE_PRIVATE);
            int asked = prefs.getInt("batteryAsks", 0);
            if (asked >= 3 || batteryAskedThisRun) return;
            if (getSystemService(android.os.PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())) return;
            batteryAskedThisRun = true;
            prefs.edit().putInt("batteryAsks", asked + 1).apply();
            startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
        } catch (Exception ignored) {}
    }

    /**
     * #667: Picture-in-Picture can be switched off per app in the phone's settings. The first time a video song plays in a launch and it
     * is off, say what it is for and open that exact setting. Up to 3 launches in total, like the battery ask.
     */
    private boolean pipAskedThisRun;

    private boolean pipAllowed() {
        if (Build.VERSION.SDK_INT < 26 || !getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_PICTURE_IN_PICTURE)) return true;   // nothing to ask for
        try {
            android.app.AppOpsManager ops = (android.app.AppOpsManager) getSystemService(APP_OPS_SERVICE);
            return ops.checkOpNoThrow(android.app.AppOpsManager.OPSTR_PICTURE_IN_PICTURE, android.os.Process.myUid(), getPackageName())
                == android.app.AppOpsManager.MODE_ALLOWED;
        } catch (Exception e) { return true; }
    }

    private void askPipPermission() {
        try {
            android.content.SharedPreferences prefs = getSharedPreferences("ebb", MODE_PRIVATE);
            int asked = prefs.getInt("pipAsks", 0);
            if (asked >= 3 || pipAskedThisRun || pipAllowed()) return;
            pipAskedThisRun = true;
            prefs.edit().putInt("pipAsks", asked + 1).apply();
            new android.app.AlertDialog.Builder(this)
                .setTitle("Keep the video playing")
                .setMessage("Turn on Picture-in-picture for EBBLESS and the video keeps playing in a small window when you switch to another app.")
                .setPositiveButton("Open setting", (d, w) -> {
                    try {
                        startActivity(new Intent("android.settings.PICTURE_IN_PICTURE_SETTINGS", Uri.parse("package:" + getPackageName())));
                    } catch (Exception e) {
                        try { startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) {}
                    }
                })
                .setNegativeButton("Not now", null)
                .show();
        } catch (Exception ignored) {}
    }

    private long lastReclaimAt;

    /**
     * The phone is short on memory (the low-memory killer took this app after 46 min of screen-off playback, #584): have the page
     * hand back whatever garbage it is holding now rather than on its 4-minute timer. At most once every 20 s.
     */
    @Override public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        long now = android.os.SystemClock.elapsedRealtime();
        if (web == null || level < TRIM_MEMORY_RUNNING_LOW || now - lastReclaimAt < 20000) return;
        lastReclaimAt = now;
        web.evaluateJavascript("window.__ebbReclaim&&__ebbReclaim()", null);
    }

    private void splashDone() {
        splash = null;
        splashHolding = false;
        Updater.holdForEnter = false;
        if (web == null) return;
        // the library's background video loads 6 s later, not now: this is the moment the first song's player starts, and decoding a video
        // on a budget phone at the same time is what made the first seconds of a song skip (#578). The web splash stays cloaked
        // (waking it here showed it fading out under a late-processed Enter); it wakes itself when the visitor returns to it.
        // Changing the user agent here would reload the page (it did, ~1s after every Enter), so the page remembers instead.
        web.evaluateJavascript("(function(){try{sessionStorage.setItem('ebbless:nsplashDone','1');}catch(e){}if(window.__ebbSplashDone)__ebbSplashDone();setTimeout(function(){var v=document.querySelector('video.lib-bg-video');if(v&&!v.getAttribute('src'))v.src=v.getAttribute('data-src').replace('.mp4','-alpha.webm');},6000);})()", null);
    }

    /** Register (or remove, or rebuild) the ad-skip script for the YouTube embed frames to match the on/off state and the current live rules. */
    private void syncAdScript() {
        if (web == null) return;
        try {
            boolean want = AdBlock.enabled(this);
            String sig = AdBlock.scriptSig(this);
            if (adScript != null && (!want || !sig.equals(adScriptSig))) { adScript.remove(); adScript = null; }
            String src = AdBlock.scriptSource(this);
            if (want && src != null && adScript == null
                    && androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.DOCUMENT_START_SCRIPT)) {
                adScript = androidx.webkit.WebViewCompat.addDocumentStartJavaScript(web, src,
                        new java.util.HashSet<>(java.util.Arrays.asList(AdBlock.ORIGINS)));
                adScriptSig = sig;
            }
        } catch (Throwable t) { /* never break playback over ad blocking */ }
    }

    /** Runs a line of script in the page once this screen is back in front (the sign-in window was on top). */
    private void toPage(String js) {
        new Handler(Looper.getMainLooper()).postDelayed(() -> { if (web != null) web.evaluateJavascript(js, null); }, 500);
    }

    private void initWeb(Bundle b) {
        AdBlock.init(this);   // request rules must be loaded before the first request
        web = new KeepAliveWebView(this);
        web.setBackgroundColor(0xFF000000);
        root.addView(web, 0, new FrameLayout.LayoutParams(-1, -1));
        web.addJavascriptInterface(new Object() {
            @android.webkit.JavascriptInterface public void ready() {}
            /** Bring your music, Spotify: opens the sign-in window; the page's export script runs there and the library comes back through window.__ebbSpotifyLibrary. */
            @android.webkit.JavascriptInterface public void spotifyImport(String script) {
                runOnUiThread(() -> {
                    SpotifyImportActivity.sink = new SpotifyImportActivity.Sink() {
                        @Override public void result(String json) { toPage("window.__ebbSpotifyLibrary&&__ebbSpotifyLibrary(" + JSONObject.quote(json) + ")"); }
                        @Override public void failed(String message) { toPage("window.__ebbSpotifyFail&&__ebbSpotifyFail(" + JSONObject.quote(message) + ")"); }
                    };
                    startActivity(new Intent(MainActivity.this, SpotifyImportActivity.class).putExtra("script", script));
                });
            }
            /** Eco mode was switched (in the page): remembered so the next native splash skips its video and fades. */
            @android.webkit.JavascriptInterface public void eco(boolean on) { getSharedPreferences("ebb", MODE_PRIVATE).edit().putBoolean("eco", on).apply(); }
            /** The page has wired up its own Enter / Tutorial. */
            @android.webkit.JavascriptInterface public void choiceReady() { runOnUiThread(() -> { if (splash != null) splash.pageReady(); }); }
            /** The beta lock is showing: the splash must not cover it. */
            @android.webkit.JavascriptInterface public void lock() {
                runOnUiThread(() -> {
                    if (splash == null) return;
                    if (web != null) web.evaluateJavascript("(function(){var s=document.getElementById('splash');if(s)s.classList.add('is-hidden');})()", null);
                    splash.dropForLock();
                });
            }
            /** #727: the page wants a streamed song's waveform; peaks come back through window.__ebbWavePeaks. */
            @android.webkit.JavascriptInterface public void waveRequest(String videoId) {
                if (wavePeaks == null) {
                    WavePeaks.setCacheDir(getCacheDir());
                    wavePeaks = new WavePeaks((id, peaks) -> runOnUiThread(() -> {
                        if (web == null) return;
                        StringBuilder sb = new StringBuilder("window.__ebbWavePeaks&&__ebbWavePeaks(").append(JSONObject.quote(id)).append(",[");
                        for (int i = 0; i < peaks.length; i++) sb.append(i == 0 ? "" : ",").append(peaks[i]);
                        web.evaluateJavascript(sb.append("])").toString(), null);
                    }));
                }
                wavePeaks.request(videoId);
            }
            /** The page's play state, so a restarted service knows whether the music was playing when the process was killed. */
            @android.webkit.JavascriptInterface public void playing(boolean on) {
                getSharedPreferences("ebb", MODE_PRIVATE).edit().putBoolean("playing", on).apply();
                pagePlaying = on;
                tellWatchdog(on);
                AudioInterrupts ai = interrupts;
                if (ai != null) ai.pagePlaying(on);
                if (on) runOnUiThread(() -> askBatteryExemption());
            }
            /** #746 follow-up: are music links set to open in EBBLESS? "unsupported" (Android 11 and below ask each time anyway), "all", "some", "none", or "unknown" on any failure. */
            @android.webkit.JavascriptInterface public String linkState() {
                try {
                    if (Build.VERSION.SDK_INT < 31) return "unsupported";
                    android.content.pm.verify.domain.DomainVerificationManager dvm =
                            (android.content.pm.verify.domain.DomainVerificationManager) getSystemService(android.content.pm.verify.domain.DomainVerificationManager.class);
                    if (dvm == null) return "unknown";
                    android.content.pm.verify.domain.DomainVerificationUserState st = dvm.getDomainVerificationUserState(getPackageName());
                    if (st == null) return "unknown";
                    java.util.Map<String, Integer> hosts = st.getHostToStateMap();
                    String[] want = { "open.spotify.com", "music.apple.com", "music.youtube.com" };
                    int on = 0;
                    for (String h : want) {
                        Integer v = hosts == null ? null : hosts.get(h);
                        if (v != null && (v == android.content.pm.verify.domain.DomainVerificationUserState.DOMAIN_STATE_SELECTED
                                || v == android.content.pm.verify.domain.DomainVerificationUserState.DOMAIN_STATE_VERIFIED)) on++;
                    }
                    return on == want.length ? "all" : on > 0 ? "some" : "none";
                } catch (Throwable t) { return "unknown"; }
            }
            /** #746 follow-up: opens this app's "Open by default" page (Android 12+), or its app-details page if that is missing. The user ticks the links themselves. */
            @android.webkit.JavascriptInterface public void openLinkSettings() {
                runOnUiThread(() -> {
                    Uri pkg = Uri.parse("package:" + getPackageName());
                    try {
                        startActivity(new Intent(android.provider.Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS, pkg));
                    } catch (Throwable t) {
                        try { startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg)); } catch (Throwable t2) { /* nothing to open */ }
                    }
                });
            }
            /** #746 follow-up: which of open.spotify.com, music.apple.com, music.youtube.com are on for EBBLESS right now, comma-separated ("" when none). "unsupported" below Android 12, "unknown" on any failure. Spotify is often greyed because Spotify's own app holds that link, so the page reads each host on its own. */
            @android.webkit.JavascriptInterface public String linkHosts() {
                try {
                    if (Build.VERSION.SDK_INT < 31) return "unsupported";
                    android.content.pm.verify.domain.DomainVerificationManager dvm =
                            (android.content.pm.verify.domain.DomainVerificationManager) getSystemService(android.content.pm.verify.domain.DomainVerificationManager.class);
                    if (dvm == null) return "unknown";
                    android.content.pm.verify.domain.DomainVerificationUserState st = dvm.getDomainVerificationUserState(getPackageName());
                    if (st == null) return "unknown";
                    java.util.Map<String, Integer> hosts = st.getHostToStateMap();
                    String[] want = { "open.spotify.com", "music.apple.com", "music.youtube.com" };
                    StringBuilder sb = new StringBuilder();
                    for (String h : want) {
                        Integer v = hosts == null ? null : hosts.get(h);
                        if (v != null && (v == android.content.pm.verify.domain.DomainVerificationUserState.DOMAIN_STATE_SELECTED
                                || v == android.content.pm.verify.domain.DomainVerificationUserState.DOMAIN_STATE_VERIFIED)) {
                            if (sb.length() > 0) sb.append(',');
                            sb.append(h);
                        }
                    }
                    return sb.toString();
                } catch (Throwable t) { return "unknown"; }
            }
            /** #746 follow-up: is Spotify's app installed? (The manifest declares it in queries, which Android 11+ needs to answer this.) */
            @android.webkit.JavascriptInterface public boolean spotifyInstalled() {
                try { getPackageManager().getPackageInfo("com.spotify.music", 0); return true; } catch (Throwable t) { return false; }
            }
            /** #746 follow-up: opens Spotify's own "Open by default" page (Android 12+) so the user can turn off its Open supported links; falls back to Spotify's app-details page, then to this app's link settings. */
            @android.webkit.JavascriptInterface public void openSpotifyLinkSettings() {
                runOnUiThread(() -> {
                    Uri pkg = Uri.parse("package:com.spotify.music");
                    try {
                        startActivity(new Intent(android.provider.Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS, pkg));
                    } catch (Throwable t) {
                        try {
                            startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg));
                        } catch (Throwable t2) {
                            try {
                                startActivity(new Intent(android.provider.Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS, Uri.parse("package:" + getPackageName())));
                            } catch (Throwable t3) { /* nothing to open */ }
                        }
                    }
                });
            }
            /** The page: a video song is (not) playing right now, so leaving the app should (not) open Picture-in-Picture. */
            @android.webkit.JavascriptInterface public void videoPip(boolean on) { videoPip = on; if (on) runOnUiThread(() -> askPipPermission()); }
            /** The page's player state (title, artist, art, play state, position, liked) for the lock screen and notification player. */
            @android.webkit.JavascriptInterface public void media(String json) { PlaybackService.media(json); }
            /** Settings > Reload app: fetch the live page now (the saved copy is a launch behind), then load it. */
            @android.webkit.JavascriptInterface public boolean pageUpdated() { return pageStale; }
            @android.webkit.JavascriptInterface public void reloadFresh() {
                runOnUiThread(() -> refreshPageCopy(() -> { if (web != null) web.loadUrl(HOME, java.util.Collections.singletonMap("Cache-Control", "no-cache")); }));
            }
            /** Ad blocking user switch (default on). Applies to the next page load; the remote kill switch can still force it off. */
            @android.webkit.JavascriptInterface public boolean adblockOn() { return AdBlock.enabled(MainActivity.this); }
            @android.webkit.JavascriptInterface public void setAdblock(boolean on) { AdBlock.setUser(MainActivity.this, on); runOnUiThread(() -> syncAdScript()); }
            /** Settings > Reload now: refetch the live ad rules and script, rebuild the registered script. The page polls adblockStatus() ("state|text"), then reloads. */
            @android.webkit.JavascriptInterface public void adblockRefresh() { AdBlock.reloadNow(MainActivity.this, () -> runOnUiThread(() -> syncAdScript())); }
            @android.webkit.JavascriptInterface public String adblockStatus() { return AdBlock.status; }
            /** JSON {version, source, blocking, killSwitch} for the Settings debug line. */
            @android.webkit.JavascriptInterface public String adblockInfo() { return AdBlock.info(MainActivity.this); }
            /** Settings > Update app: check now, install if newer. The page polls updateStatus() ("state|text"). */
            @android.webkit.JavascriptInterface public void updateNow() { Updater.checkNow(MainActivity.this); }
            @android.webkit.JavascriptInterface public String updateStatus() { return Updater.status; }
            @android.webkit.JavascriptInterface public String appVersion() {
                try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Throwable t) { return ""; }
            }
            /** Voice DJ (#553): "louder"/"quieter" move the phone's media volume one step. dir > 0 up, < 0 down, 0 just reads. Returns "level/max", or "" on failure. */
            @android.webkit.JavascriptInterface public String adjustVolume(int dir) {
                try {
                    android.media.AudioManager am = (android.media.AudioManager) getSystemService(android.content.Context.AUDIO_SERVICE);
                    if (am == null) return "";
                    if (dir != 0) am.adjustStreamVolume(android.media.AudioManager.STREAM_MUSIC, dir > 0 ? android.media.AudioManager.ADJUST_RAISE : android.media.AudioManager.ADJUST_LOWER, 0);
                    return am.getStreamVolume(android.media.AudioManager.STREAM_MUSIC) + "/" + am.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC);
                } catch (Throwable t) { return ""; }
            }
            /** Voice DJ (#553): the native speech recognizer behind the mic (the WebView has no Web Speech). False when the device has no speech service. */
            @android.webkit.JavascriptInterface public boolean voiceAvailable() {
                try { return SpeechRecognizer.isRecognitionAvailable(MainActivity.this); } catch (Throwable t) { return false; }
            }
            /** Starts one listening session; results come back through window.__ebbSpeech(id, kind, text). */
            @android.webkit.JavascriptInterface public void listen(final String id) { runOnUiThread(() -> voiceListen(id)); }
            /** Stop listening but still deliver what was heard so far. */
            @android.webkit.JavascriptInterface public void stop(final String id) { runOnUiThread(() -> voiceStop(id)); }
            /** Abandon the session without a result. */
            @android.webkit.JavascriptInterface public void cancel(final String id) { runOnUiThread(() -> voiceCancel(id)); }
            /** #691: the page's current accent as #rrggbb; kept for the full-screen player (also across process death). */
            /** iPod player: the user's playlists as [{id,name}] (capped by the page), so the lock screen iPod can list and play them. */
            @android.webkit.JavascriptInterface public void setLibrary(String json) { PlaybackService.setLibrary(MainActivity.this, json); }
            /** iPod player: https cover URLs of the most listened albums, for the Ebbazzled tiles. */
            @android.webkit.JavascriptInterface public void setTopCovers(String json) { PlaybackService.setTopCovers(MainActivity.this, json); }
            @android.webkit.JavascriptInterface public void accent(String hex) { PlaybackService.setAccent(MainActivity.this, hex); }
            @android.webkit.JavascriptInterface public void accentOverride(String css) {
                getSharedPreferences("ebb", MODE_PRIVATE).edit().putString("accentOverride", css == null ? "" : css).apply();
            }
        }, "EbbNative");

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        // Drop the "; wv" marker (some embeds treat WebViews as second-class) and say who we are.
        s.setUserAgentString(s.getUserAgentString().replace("; wv)", ")") + " EBBLESS-Android/0.1" + (splashHolding ? " NativeSplash" : "") + (recoveredLaunch ? " Recovered" : ""));
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, true);

        web.setWebViewClient(new WebViewClient() {
            @Override public android.webkit.WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                if (AdBlock.enabled(MainActivity.this) && AdBlock.isAd(r.getUrl())) return AdBlock.empty();
                android.webkit.WebResourceResponse bundled = bundledVideo(r);
                if (bundled == null) bundled = cachedPage(r);
                return bundled != null ? bundled : super.shouldInterceptRequest(v, r);
            }
            @Override public void onPageFinished(WebView v, String url) { pushInsets(); deliverLink(); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame()) return false;
                return route(r.getUrl());
            }
        });
        syncAdScript();
        AdBlock.refreshRemote(this, () -> runOnUiThread(() -> syncAdScript()));
        web.setWebChromeClient(new WebChromeClient() {
            // the page's file inputs (Add your songs, Change art, picture vibes): Android's own picker, no storage permission needed
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
                if (fileChosen != null) fileChosen.onReceiveValue(null);
                fileChosen = done;
                Intent i = p.createIntent();
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(i, FILE_CHOOSER); return true; }
                catch (android.content.ActivityNotFoundException e) { fileChosen = null; return false; }
            }
            // window.open (Google's sign-in popup, outbound links): catch the URL, never show a second window
            @Override public boolean onCreateWindow(WebView v, boolean dialog, boolean gesture, Message msg) {
                WebView tmp = new WebView(MainActivity.this);
                tmp.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
                        route(r.getUrl()); w.destroy(); return true;
                    }
                    @Override public void onPageStarted(WebView w, String url, android.graphics.Bitmap f) {
                        route(Uri.parse(url)); w.stopLoading(); w.destroy();
                    }
                });
                ((WebView.WebViewTransport) msg.obj).setWebView(tmp);
                msg.sendToTarget();
                return true;
            }
        });

        PlaybackService.sink = action -> runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript("window.__ebbMediaAction&&__ebbMediaAction(" + JSONObject.quote(action) + ")", null);
        });
        if (interrupts == null) interrupts = new AudioInterrupts(this, PlaybackService::control);
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        startForegroundService(new Intent(this, PlaybackService.class));

        if (b != null) web.restoreState(b); else web.loadUrl(((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0 ? HOME + "?mal" : HOME), java.util.Collections.singletonMap("Cache-Control", "no-cache")); // Pages caches the page 10 min; always revalidate
        handleIntent(getIntent(), b != null);   // a restored activity was recreated with its old intent: don't import its link again
        refreshPageCopy();
    }

    /**
     * Cold start spent ~2s just waiting on the network for index.html. Serve the copy saved on the last launch
     * straight from disk and refresh it in the background, so a page update shows up one launch later.
     */
    private android.webkit.WebResourceResponse cachedPage(WebResourceRequest r) {
        Uri u = r.getUrl();
        if (!r.isForMainFrame() || !"malgriot.github.io".equals(u.getHost()) || !"/EBBLESS/index.html".equals(u.getPath())) return null;
        java.io.File f = new java.io.File(getFilesDir(), "index.html");
        if (!f.isFile() || f.length() < 100000) return null;
        try {
            java.util.Map<String, String> h = new java.util.HashMap<>();
            h.put("Cache-Control", "no-cache");
            return new android.webkit.WebResourceResponse("text/html", "UTF-8", 200, "OK", h, new java.io.FileInputStream(f));
        } catch (java.io.IOException e) {
            return null;
        }
    }

    /** Pull the live index.html into filesDir for the next launch (written atomically, only if it looks whole). */
    private void refreshPageCopy() { refreshPageCopy(null); }

    private static byte[] digest(java.io.File f) throws Exception {
        java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
        try (java.io.InputStream in = new java.io.FileInputStream(f)) {
            byte[] buf = new byte[65536]; int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        return md.digest();
    }

    private void refreshPageCopy(Runnable done) {
        new Thread(() -> {
            try {
                java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(HOME).openConnection();
                c.setConnectTimeout(8000); c.setReadTimeout(15000);
                c.setRequestProperty("Cache-Control", "no-cache");
                if (c.getResponseCode() != 200) return;
                java.io.File tmp = new java.io.File(getFilesDir(), "index.html.tmp");
                try (java.io.InputStream in = c.getInputStream(); java.io.FileOutputStream out = new java.io.FileOutputStream(tmp)) {
                    byte[] buf = new byte[65536]; int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                }
                java.io.File live = new java.io.File(getFilesDir(), "index.html");
                if (tmp.length() > 100000) {
                    // the copy this launch showed was the saved one; a different live page means an update the user hasn't seen yet
                    if (done == null && live.isFile() && !java.util.Arrays.equals(digest(live), digest(tmp))) pageStale = true;
                    if (done != null) pageStale = false;
                    tmp.renameTo(live);
                } else tmp.delete();
            } catch (Exception ignored) {
            } finally {
                if (done != null) runOnUiThread(done);
            }
        }, "ebb-page-refresh").start();
    }

    /** The splash/library background videos live in the APK so they play at once; serves them with HTTP range support. */
    private android.webkit.WebResourceResponse bundledVideo(WebResourceRequest r) {
        Uri u = r.getUrl();
        String path = u.getPath();
        if (!"malgriot.github.io".equals(u.getHost()) || path == null || !path.startsWith("/EBBLESS/brand/assets/") || !(path.endsWith("-alpha.webm") || path.endsWith("/enter-sound.mp3"))) return null;
        try {
            android.content.res.AssetFileDescriptor fd = getAssets().openFd(path.substring("/EBBLESS/".length()));
            long total = fd.getLength(), start = 0, end = total - 1;
            String range = r.getRequestHeaders().get("Range");
            boolean partial = false;
            if (range != null && range.startsWith("bytes=")) {
                String[] p = range.substring(6).split("-", 2);
                try {
                    if (!p[0].isEmpty()) start = Long.parseLong(p[0]);
                    if (p.length > 1 && !p[1].isEmpty()) end = Math.min(end, Long.parseLong(p[1]));
                    partial = start <= end;
                } catch (NumberFormatException ignored) {}
            }
            java.io.InputStream in = fd.createInputStream();
            long skipped = 0;
            while (skipped < start) { long n = in.skip(start - skipped); if (n <= 0) break; skipped += n; }
            final long len = end - start + 1;
            final java.io.InputStream src = in;
            java.io.InputStream limited = new java.io.InputStream() {
                long left = len;
                @Override public int read() throws java.io.IOException { if (left <= 0) return -1; int b = src.read(); if (b >= 0) left--; return b; }
                @Override public int read(byte[] b, int o, int l) throws java.io.IOException { if (left <= 0) return -1; int n = src.read(b, o, (int) Math.min(l, left)); if (n > 0) left -= n; return n; }
                @Override public void close() throws java.io.IOException { src.close(); }
            };
            java.util.Map<String, String> h = new java.util.HashMap<>();
            h.put("Accept-Ranges", "bytes");
            h.put("Content-Length", String.valueOf(len));
            h.put("Cache-Control", "no-cache");
            h.put("Access-Control-Allow-Origin", "*");
            if (partial) h.put("Content-Range", "bytes " + start + "-" + end + "/" + total);
            return new android.webkit.WebResourceResponse(path.endsWith(".mp3") ? "audio/mpeg" : "video/webm", null, partial ? 206 : 200, partial ? "Partial Content" : "OK", h, limited);
        } catch (java.io.IOException e) {
            return null;
        }
    }

    /** true = handled here (don't load it in the WebView). */
    private boolean route(Uri u) {
        String host = u.getHost() == null ? "" : u.getHost();
        if (host.equals("malgriot.github.io") || host.equals("ebbless.space")) return false;
        if (host.equals("accounts.google.com")) { startSignin(); return true; }
        String scheme = u.getScheme() == null ? "" : u.getScheme();
        if (scheme.equals("http") || scheme.equals("https")) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
            return true;
        }
        return true;
    }

    private void startSignin() {
        byte[] r = new byte[16]; new SecureRandom().nextBytes(r);
        StringBuilder sb = new StringBuilder();
        for (byte x : r) sb.append(String.format("%02x", x));
        pendingState = sb.toString(); pendingAt = System.currentTimeMillis();
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(SIGNIN_URL + "?state=" + pendingState));
        // The EBBLESS TWA claims links on this host; aim at the default browser so it can't grab this one.
        android.content.pm.ResolveInfo rb = getPackageManager().resolveActivity(
                new Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com")), android.content.pm.PackageManager.MATCH_DEFAULT_ONLY);
        if (rb != null && rb.activityInfo != null && !"android".equals(rb.activityInfo.packageName)) i.setPackage(rb.activityInfo.packageName);
        startActivity(i);
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); handleIntent(i, false); }

    /**
     * #746: an open.spotify.com / music.apple.com / music.youtube.com link opened with EBBLESS (VIEW), or a music link shared to it
     * (SEND text). Checked here against MusicLinks, then again by the page's __ebbOpenLink, which puts it through the paste box.
     */
    private void takeLink(Intent i) {
        if (i == null || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;   // reopened from recents: already handled
        String act = i.getAction();
        String raw;
        if (Intent.ACTION_VIEW.equals(act) && i.getData() != null && "https".equalsIgnoreCase(i.getData().getScheme())) raw = i.getDataString();
        else if (Intent.ACTION_SEND.equals(act)) raw = MusicLinks.firstHttps(i.getCharSequenceExtra(Intent.EXTRA_TEXT));
        else return;
        if (raw != null && "ebbless.space".equalsIgnoreCase(Uri.parse(raw).getHost())) { i.setAction(Intent.ACTION_MAIN); i.setData(null); return; }   // our own site: the app just opens
        i.setAction(Intent.ACTION_MAIN); i.setData(null); i.removeExtra(Intent.EXTRA_TEXT);   // one use
        String link = MusicLinks.allowed(raw);
        if (link == null) {
            android.widget.Toast.makeText(this, "EBBLESS opens Spotify, Apple Music, YouTube and SoundCloud links", android.widget.Toast.LENGTH_LONG).show();
            return;
        }
        pendingLink = link;
        deliverLink();
    }

    /** Hands pendingLink to the page; if the hook isn't there yet (page still loading) it stays pending for onPageFinished. */
    private void deliverLink() {
        final String l = pendingLink;
        if (l == null || web == null) return;
        pendingLink = null;
        web.evaluateJavascript("window.__ebbOpenLink?__ebbOpenLink(" + JSONObject.quote(l) + "):false",
                r -> { if (!"true".equals(r) && pendingLink == null) pendingLink = l; });
    }

    private void handleIntent(Intent i, boolean restored) {
        if (!restored) takeLink(i);
        String wAct = i == null ? null : i.getStringExtra("widgetAction");   // a widget button tapped while the app was closed
        if (wAct != null) i.removeExtra("widgetAction");
        if (wAct != null || (i != null && i.getBooleanExtra("widgetResume", false))) {
            final String act = wAct != null ? wAct : "play";
            // #688: the widget's Resume button. The page restores the last song by itself on load, then the same "play" the notification button
            // sends starts it. A running app takes it almost at once; a cold start waits for the page to finish booting.
            i.removeExtra("widgetResume");
            boolean warm = web != null && !splashHolding && splash == null;
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> PlaybackService.control(act), warm ? 400 : 5000);
        }
        Uri d = i == null ? null : i.getData();
        if (d == null || !"ebbless".equals(d.getScheme()) || !"signin".equals(d.getHost())) return;
        android.util.Log.d("EBB/signin", "link in, fragment len=" + (d.getFragment() == null ? -1 : d.getFragment().length()) + " pending=" + (pendingState != null));
        Uri q = Uri.parse("x://x?" + d.getFragment());
        boolean ok = pendingState != null && pendingState.equals(q.getQueryParameter("state"))
                && System.currentTimeMillis() - pendingAt < SIGNIN_TTL_MS;
        android.util.Log.d("EBB/signin", "state ok=" + ok);
        pendingState = null; // one use
        String cred = q.getQueryParameter("credential");
        if (!ok || cred == null || cred.split("\\.").length != 3) return;
        if (web == null) return;
        web.evaluateJavascript("window.ebblessOnSignin && window.ebblessOnSignin(" + JSONObject.quote(cred) + ")",
                r -> android.util.Log.d("EBB/signin", "page hook returned " + r));
    }

    // #638: hand Back to the page first (it steps back inside the app or swallows it at rest);
    // only minimise if the page has no history to go back to.
    @Override public void onBackPressed() { if (web != null && web.canGoBack()) web.goBack(); else moveTaskToBack(true); }

    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); if (web != null) web.saveState(b); }   // the WebView is built a moment after the splash is up
}
