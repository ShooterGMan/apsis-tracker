package app.apsis.tracker;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.regex.Pattern;

/**
 * Home screen widget: today's pick and how many projects are drifting. Refreshes about every 30 minutes with a
 * read-only token that only this app holds (see WidgetSetupActivity). Tapping opens the project in the app.
 */
public class ApsisWidget extends AppWidgetProvider {
    static final String PREFS = "apsis_widget";
    static final String TOKEN = "token";
    private static final String CACHE = "last_summary";
    private static final Pattern ID = Pattern.compile("^[0-9a-f-]{36}$");

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        final PendingResult result = goAsync();
        final Context app = context.getApplicationContext();
        new Thread(() -> {
            try { refresh(app); } finally { result.finish(); }
        }).start();
    }

    /** Asks every Apsis widget on the home screen to refresh now. */
    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, ApsisWidget.class));
        Intent intent = new Intent(context, ApsisWidget.class).setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
        intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
        context.sendBroadcast(intent);
    }

    private static void refresh(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String token = prefs.getString(TOKEN, null);
        String host = context.getString(R.string.hostName);
        if (token == null) { show(context, null, "Tap to set up", "Connect this widget in Apsis settings", "https://" + host + "/settings#widget"); return; }
        try {
            HttpURLConnection http = (HttpURLConnection) new URL("https://" + host + "/api/widget").openConnection();
            http.setConnectTimeout(10_000);
            http.setReadTimeout(10_000);
            http.setRequestProperty("Authorization", "Bearer " + token);
            int status = http.getResponseCode();
            if (status == 401) {
                prefs.edit().remove(TOKEN).remove(CACHE).apply();
                show(context, null, "Widget removed", "Tap to set it up again", "https://" + host + "/settings#widget");
                return;
            }
            if (status != 200) { showCached(context, prefs, host); return; }
            String body = read(http.getInputStream());
            prefs.edit().putString(CACHE, body).apply();
            showSummary(context, new JSONObject(body), host);
        } catch (Exception e) {
            showCached(context, prefs, host); // offline: keep the last thing we knew
        }
    }

    private static void showCached(Context context, SharedPreferences prefs, String host) {
        try {
            String cached = prefs.getString(CACHE, null);
            if (cached != null) { showSummary(context, new JSONObject(cached), host); return; }
        } catch (Exception ignored) { }
        show(context, null, "Apsis", "Couldn’t reach Apsis. It will try again soon.", "https://" + host + "/");
    }

    private static void showSummary(Context context, JSONObject s, String host) throws Exception {
        String headline = s.optString("headline", "");
        JSONObject pick = s.optJSONObject("pick");
        if (pick == null) { show(context, headline, "Nothing to pick today", "Open Apsis", "https://" + host + "/"); return; }
        String id = pick.optString("id", "");
        // Only ever open a page on our own site, whatever the server sent.
        String url = "https://" + host + (ID.matcher(id).matches() ? "/projects/" + id : "/");
        show(context, headline, pick.optString("name", ""), pick.optString("detail", ""), url);
    }

    private static void show(Context context, String headline, String title, String detail, String url) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.apsis_widget);
        views.setTextViewText(R.id.widget_label, headline == null || headline.isEmpty() ? "Apsis" : "Today’s pick · " + headline);
        views.setTextViewText(R.id.widget_title, title);
        views.setTextViewText(R.id.widget_detail, detail);
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).setClass(context, LauncherActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        views.setOnClickPendingIntent(R.id.widget_root,
                PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        manager.updateAppWidget(new ComponentName(context, ApsisWidget.class), views);
    }

    private static String read(InputStream in) throws Exception {
        try (InputStream stream = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            int n;
            while ((n = stream.read(buffer)) > 0 && out.size() < 64_000) out.write(buffer, 0, n);
            return out.toString("UTF-8");
        }
    }
}
