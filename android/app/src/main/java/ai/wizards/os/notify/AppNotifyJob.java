package ai.wizards.os.notify;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** Backstop for {@link AppNotify} after the app process was killed: one read of the Notifications app. */
public class AppNotifyJob extends JobService {
    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            // In front nothing is posted and the push line (when up) reads each new item at once: no read here (issue 2333).
            try { if (ai.wizards.os.device.FrontPause.reads(ai.wizards.os.device.AppState.front())) AppNotify.pollOnce(getApplicationContext()); }
            finally { jobFinished(params, false); }
        }, "wizard-app-notify-job").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) { return true; }
}
