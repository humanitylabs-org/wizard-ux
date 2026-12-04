package ai.wizards.os.notify;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** Backstop for ReplyWatcher after the app process was killed: one poll pass, then reschedule while runs remain. */
public class ReplyJob extends JobService {
    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            // In front the shell shows the run and nothing may be posted: no read and no next job (wizard-ux issue
            // 2333); leaving the app (ReplyWatcher.appBack) reads at once and schedules the backstop again.
            boolean reads = ai.wizards.os.device.FrontPause.reads(ai.wizards.os.device.AppState.front());
            if (reads) ReplyWatcher.pollOnce(getApplicationContext());
            jobFinished(params, false);
            if (reads && ReplyWatcher.count(getApplicationContext()) > 0) ReplyWatcher.scheduleJob(getApplicationContext());
        }, "wizard-reply-job").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) { return true; }
}
