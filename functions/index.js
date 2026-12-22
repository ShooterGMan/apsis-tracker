const { defineSecret, defineString } = require("firebase-functions/params");
const { onSchedule } = require("firebase-functions/v2/scheduler");

const secret = defineSecret("CRON_SECRET");
const appUrl = defineString("APP_URL");

/** Wakes the app every 15 minutes. The app decides who is due a reminder, at a random moment in their hours. */
exports.reminders = onSchedule({ schedule: "every 15 minutes", region: "asia-southeast1", secrets: [secret], maxInstances: 1 }, async () => {
  const res = await fetch(`${appUrl.value()}/api/cron/nudges`, { method: "POST", headers: { authorization: `Bearer ${secret.value()}` } });
  if (!res.ok) throw new Error(`Reminders failed: ${res.status}`);
  console.log(await res.text());
});
