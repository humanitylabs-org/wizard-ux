import Foundation

/// Which apps get the iPhone's own media player, and which URLs that player may open (wizard-ux issue 1664).
/// The same rules as the Android app (android/.../audio/AudioPolicy.java, wizard-ux issue 1661), Foundation only so
/// `ios/tests/audio/run.sh` checks it on any Mac (or in a Linux swift container) without Xcode.
enum WizardAudioPolicy {
    static let methods: Set<String> = ["capabilities", "attach", "state", "load", "play", "pause", "seek", "next", "previous", "jump",
                                       "enqueueNext", "removeCurrent", "removeUpcoming", "volume", "rate", "sleep", "detach", "stop"]
    static let music = "wizard-music", podcasts = "wizard-podcasts"
    /// Exactly these apps get the phone's media player, the way only Maps gets location. Never widen this from the registry.
    static let apps: Set<String> = [music, podcasts]

    static func admitted(_ appId: String?) -> Bool { appId.map(apps.contains) ?? false }
    /// Podcasts is spoken word: its own audio mode, and -15/+30 buttons instead of next/previous.
    static func spoken(_ appId: String?) -> Bool { appId == podcasts }
    /// Where a return to the app goes while it plays: the app that owns the playback.
    static func openPath(_ appId: String?) -> String { "/wizard-os-home/?open=" + (admitted(appId) ? appId! : music) }

    static func trackId(_ appId: String?, _ id: String?) -> Bool {
        guard let id else { return false }
        if appId == podcasts { return full(id, "ep:[0-9]{1,12}") }
        return appId == music && full(id, "(?:yt|lib):[A-Za-z0-9_-]{1,40}")
    }

    /// A skip size the app asked for, clamped to 5...120 s; 0 means use next/previous.
    static func skipSeconds(_ seconds: Double?) -> Double {
        guard let seconds, !seconds.isNaN, seconds > 0 else { return 0 }
        return (max(5, min(120, seconds))).rounded()
    }

    /// A playback speed the app asked for (wizard-ux issue 2061), clamped to 0.5...3; anything unreadable is 1.
    static func rate(_ value: Double?) -> Float {
        guard let value, value.isFinite, value > 0 else { return 1 }
        return Float(max(0.5, min(3, value)))
    }

    /// `/path` on this Wizard becomes `https://wizard/path`; anything else is left for `trusted` to refuse.
    static func absolute(_ raw: String, origin: String) -> String {
        raw.hasPrefix("/") && !raw.hasPrefix("//") ? origin + raw : raw
    }

    /// kind: "stream", "art", "progress" (Podcasts); "stream", "art", "more", "feedback" (Music, its original rules).
    static func trusted(_ url: String?, origin: String, kind: String, app: String) -> Bool {
        guard admitted(app), let url, url.count <= 4096, !url.contains("\\"), !url.contains(".."),
              !url.replacingOccurrences(of: "%3a", with: ":", options: .caseInsensitive).contains("%"),
              !url.contains(where: { $0.isNewline || $0 == " " }),
              let u = URLComponents(string: url), let o = URLComponents(string: origin),
              sameOrigin(u, o), u.fragment == nil else { return false }
        let p = u.percentEncodedPath.replacingOccurrences(of: "%3a", with: ":", options: .caseInsensitive)
        if app == podcasts {
            if u.percentEncodedQuery != nil { return false }
            switch kind {
            case "stream": return full(p, "/\(podcasts)/api/episodes/[0-9]{1,12}/audio")
            case "art": return full(p, "/\(podcasts)/api/(?:episodes|shows)/[0-9]{1,12}/art")
            case "progress": return full(p, "/\(podcasts)/api/episodes/[0-9]{1,12}/progress")
            default: return false
            }
        }
        switch kind {
        case "stream", "art": return u.percentEncodedQuery == nil && full(p, "/\(music)/\(kind)/(?:yt|lib):[A-Za-z0-9_-]{1,40}")
        case "more": return full(p, "/\(music)/api/station/[a-f0-9]{16}/more")
        case "feedback": return u.percentEncodedQuery == nil && p == "/\(music)/api/feedback"
        default: return false
        }
    }

    /// The media URL the native player may open, or nil (wizard-ux issue 2832). Music adds a lone `?t=<ticket>`
    /// (the Music server's media-ticket.mjs) to every stream/art address it answers with, station refills included; the
    /// player signs in with the shell's cookies and doesn't need it, so that one query is dropped before the unchanged
    /// trust check. Any other query is refused.
    static func media(_ url: String?, origin: String, kind: String, app: String) -> String? {
        guard var clean = url else { return nil }
        if app == music, kind == "stream" || kind == "art",
           let r = clean.range(of: "\\?t=[a-z0-9]{1,16}\\.[A-Za-z0-9_-]{1,64}$", options: .regularExpression) { clean.removeSubrange(r) }
        return trusted(clean, origin: origin, kind: kind, app: app) ? clean : nil
    }

    /// The Wizard shell page itself (main frame): the only page that may drive the player.
    static func shell(_ url: String?, origin: String) -> Bool {
        guard let url, let u = URLComponents(string: url), let o = URLComponents(string: origin), sameOrigin(u, o) else { return false }
        return u.percentEncodedPath.hasPrefix("/wizard-os-home/") && !u.percentEncodedPath.contains("..") && !u.percentEncodedPath.contains("%")
    }

    // MARK: what the player does (the iPhone player calls these; ios/tests/audio checks them)

    /// Lock-screen / Control Center buttons for the owner. Podcasts asks for skip sizes and gets back 15 / forward 30
    /// (MPRemoteCommandCenter skipBackward/skipForward with these preferredIntervals) in place of previous/next;
    /// Music asks for none and gets previous/next. The progress bar can always be dragged.
    struct Controls: Equatable {
        let skipBack: Double, skipForward: Double
        var nextPrevious: Bool { skipBack <= 0 && skipForward <= 0 }
        var scrub: Bool { true }
    }
    static func controls(back: Double?, forward: Double?) -> Controls {
        Controls(skipBack: skipSeconds(back), skipForward: skipSeconds(forward))
    }

    /// The audio mode for the owner's session: spoken word for Podcasts, default for Music (both category playback).
    static func sessionMode(_ appId: String?) -> String { spoken(appId) ? "spokenAudio" : "default" }

    /// What an AVAudioSession interruption (a call, an alarm, Siri) does, from its raw userInfo values
    /// (AVAudioSession.InterruptionType: began 1, ended 0; InterruptionOptions.shouldResume 1).
    enum Interruption: Equatable { case pause, resume, nothing }
    static func interruption(type: UInt?, options: UInt?, wasPlaying: Bool) -> Interruption {
        switch type {
        case 1?: return wasPlaying ? .pause : .nothing
        case 0?: return wasPlaying && ((options ?? 0) & 1) != 0 ? .resume : .nothing
        default: return .nothing
        }
    }

    /// Headphones or a Bluetooth speaker went away (AVAudioSession.RouteChangeReason.oldDeviceUnavailable, raw 2): pause,
    /// like every iPhone media app. Any other route change (new headphones, a category change) leaves playback alone.
    static func pausesOnRouteChange(_ reason: UInt?) -> Bool { reason == 2 }

    /// Past the first 4 s, previous restarts the track (like Android's player); otherwise it goes one back.
    static func previousRestarts(position: Double, index: Int) -> Bool { position > 4 || index <= 0 }

    /// Podcasts' place is saved by the player itself this often while it plays, and on pause and at the end.
    static let progressEvery: Double = 15

    /// The body the player POSTs to the episode's progress URL (Podcasts only; nil for other apps or no episode).
    static func progressBody(app: String?, position: Double, duration: Double, completed: Bool) -> [String: Any]? {
        guard spoken(app), position.isFinite, duration.isFinite else { return nil }
        var body: [String: Any] = ["position": completed && duration > 0 ? duration : max(0, position)]
        if duration > 0 { body["duration"] = duration }
        if completed { body["completed"] = true }
        return body
    }

    /// Title, artist and album lines for the lock screen from the app's track; Podcasts' show also goes in the podcast line.
    static func nowPlayingText(app: String?, track: [String: Any]) -> (title: String, artist: String, album: String, podcast: String?) {
        let line = { (k: String) -> String in String((track[k] as? String ?? "").prefix(500)) }
        let artist = line("artist")
        return (line("title"), artist, line("album"), spoken(app) && !artist.isEmpty ? artist : nil)
    }

    private static func sameOrigin(_ u: URLComponents, _ o: URLComponents) -> Bool {
        guard let us = u.scheme?.lowercased(), us == o.scheme?.lowercased(), us == "https",
              let uh = u.percentEncodedHost?.lowercased(), !uh.isEmpty, uh == o.percentEncodedHost?.lowercased(),
              u.user == nil, u.password == nil else { return false }
        return (u.port ?? 443) == (o.port ?? 443)
    }

    private static func full(_ s: String, _ pattern: String) -> Bool {
        !s.contains(where: \.isNewline) && s.range(of: "^(?:" + pattern + ")$", options: .regularExpression) != nil
    }
}

/// The iPhone player's sleep timer (wizard-ux issue 3453): stop after a while, or at the end of the current track. The
/// same rules as Android's SleepTimer.java. Only the arithmetic; WizardAudioPlayer asks it and acts. Times are seconds
/// of `clock`, real time whatever the playback speed.
struct WizardSleepTimer {
    /// The sound fades out over the last seconds, so it is silent when the time is up.
    static let fade: Double = 10, shortest: Double = 1, longest: Double = 12 * 3600
    private(set) var on = false
    private var end = false
    private var deadline: Double = 0
    var atTrackEnd: Bool { on && end }

    mutating func after(_ seconds: Double, now: Double) {
        on = true; end = false
        deadline = now + (seconds.isNaN ? Self.shortest : max(Self.shortest, min(Self.longest, seconds)))
    }
    mutating func atEnd() { on = true; end = true }
    mutating func off() { on = false; end = false }

    /// What is left of the track in real time (nil: its length is not known yet). 20 s of an episode at 2x is 10 s.
    static func trackLeft(duration: Double, position: Double, speed: Float) -> Double? {
        duration > 0 && speed > 0 ? max(0, (duration - position) / Double(speed)) : nil
    }
    func left(now: Double, trackLeft: Double?) -> Double? { end ? trackLeft : max(0, deadline - now) }
    func over(now: Double) -> Bool { on && !end && now >= deadline }
    static func gain(_ left: Double?) -> Float { left.map { Float(max(0, min(1, $0 / fade))) } ?? 1 }
    /// When to look again: often while fading; each second for a track's end, which a seek or a new speed moves.
    func nextCheck(_ left: Double?) -> Double {
        let most: Double = end ? 1 : 15
        guard let left else { return most }
        return left > Self.fade ? max(0.001, min(most, left - Self.fade)) : max(end ? 0.2 : 0.001, min(0.2, left))
    }

    /// Seconds that keep counting while the phone sleeps (Darwin's CLOCK_MONOTONIC does, unlike systemUptime).
    static func clock() -> Double {
        var t = timespec()
        clock_gettime(CLOCK_MONOTONIC, &t)
        return Double(t.tv_sec) + Double(t.tv_nsec) / 1_000_000_000
    }
}
