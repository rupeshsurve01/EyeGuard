# BlinkSentry for Windows privacy policy

Last updated 1 January 2027. This policy covers the Windows desktop app.

## Camera and eye monitoring

You decide whether to enable camera features. BlinkSentry requests video when you start or resume monitoring, when a timed pause ends, when a session resumes after unlocking Windows, or at sign-in if you enable automatic monitoring. It does not request audio. A model running on your computer uses facial landmarks and eyelid movements to count blinks and estimate camera distance. BlinkSentry does not identify you, save pictures or video, or send camera frames or facial measurements to us or other services.

## When monitoring runs

Pausing from the tray releases the camera for 15, 30 or 60 minutes. The timer stays in memory while the app is running. When the pause ends, BlinkSentry tries the same camera once, waiting for unlock if needed. Choose Resume monitoring to return early or Stop camera to cancel the timer. If another app blocks the camera, you can retry manually. BlinkSentry does not check which meeting apps you use.

Switching pages or closing the window to the system tray can leave monitoring active. Locking Windows releases the camera. Unlocking starts a fresh session if monitoring was running. To stop, use Stop camera in BlinkSentry or the tray menu. You can also turn off camera features in Settings or quit from the tray.

Launch at sign-in can run BlinkSentry in the system tray. The camera stays off unless you separately enable Start camera at sign-in. This saves the approved camera’s device identifier on this PC so monitoring can start automatically with that camera after you sign in. If Windows is locked, monitoring waits for unlock. Stop camera ends the current session. Turn off Start camera at sign-in to prevent future automatic starts.

## Reminders and preferences

Even with the camera off, the app uses the time since your last keyboard or mouse input to schedule breaks. It does not read what you type. The app keeps reminder text, notification timing, privacy choices, sensitivity and other settings on this PC. A saved camera angle uses the camera's device identifier. If you enable launch at sign-in, BlinkSentry registers its location with Windows for your account.

## Optional daily history

Camera features and Save daily statistics are both selected when you first see setup. You can turn either off before finishing. Skip setup leaves both off. Finishing setup does not start the camera.

When saving is on, BlinkSentry keeps daily blink counts, tracked time, time with a distance estimate and time spent close to the camera. You can review these totals in Statistics. They stay on this PC until you delete them or set a limit of 7, 30 or 90 calendar days including today in Settings. BlinkSentry removes expired days at startup and while the app is running. Choosing to stop saving leaves previous days on this PC until you delete them or choose a new retention period.

## Storage and deletion

BlinkSentry uses local app storage under your Windows user profile. It does not sync your monitoring history or preferences to an BlinkSentry server. Anyone with access to your Windows profile may be able to see this data. Use Settings to delete all daily history. Deleting history leaves your preferences, reminder timing and live session in place. If saving is enabled, new activity can appear immediately. You can edit reminder text in Reminders.

## Questions

For general questions, use the project issue tracker at https://github.com/rupeshsurve01/EyeGuard/issues. Issues are public. Do not post personal information, monitoring records or camera images.
