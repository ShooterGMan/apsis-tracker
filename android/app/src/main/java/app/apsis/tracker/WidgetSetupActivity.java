package app.apsis.tracker;

import android.app.Activity;
import android.app.AlertDialog;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

/**
 * Receives the widget's token from Apsis settings, through an intent link that names this app's package.
 * Asks first, so a link from some other site can't silently swap in a different account.
 */
public class WidgetSetupActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Uri data = getIntent().getData();
        final String token = data == null ? null : data.getQueryParameter("token");
        if (token == null || !token.matches("^apsisw_[A-Za-z0-9_-]{20,100}$")) { finish(); return; }
        new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle("Connect the widget?")
                .setMessage("The Apsis home screen widget will show today’s pick and how many projects are drifting. Only connect it if you just pressed the button in your own Apsis settings.")
                .setPositiveButton("Connect", (d, w) -> {
                    getSharedPreferences(ApsisWidget.PREFS, MODE_PRIVATE).edit().putString(ApsisWidget.TOKEN, token).apply();
                    ApsisWidget.refreshAll(this);
                    Toast.makeText(this, "Widget connected. Add it from your home screen’s widget list.", Toast.LENGTH_LONG).show();
                    finish();
                })
                .setNegativeButton("Cancel", (d, w) -> finish())
                .setOnCancelListener(d -> finish())
                .show();
    }
}
