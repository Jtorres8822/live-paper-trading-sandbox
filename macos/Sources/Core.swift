// Core logic shared by the app and its tests: paths, versions, the bundled server, and the updater.
import Foundation
import CryptoKit

let appName = "Paper Trading Sandbox"
let preferredPort: UInt16 = 47811

// MARK: - Paths

enum Paths {
    static let env = ProcessInfo.processInfo.environment
    static let support: URL = {
        let u = env["PTS_SUPPORT"].map { URL(fileURLWithPath: $0, isDirectory: true) } ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent(appName, isDirectory: true)
        try? FileManager.default.createDirectory(at: u, withIntermediateDirectories: true)
        return u
    }()
    static var app: URL { support.appendingPathComponent("app", isDirectory: true) }        // live code, replaced by updates
    static var previous: URL { support.appendingPathComponent("app.previous", isDirectory: true) }
    static var state: URL { support.appendingPathComponent("portfolio.json") }
    static var log: URL { support.appendingPathComponent("server.log") }
    static var resources: URL { env["PTS_RESOURCES"].map { URL(fileURLWithPath: $0, isDirectory: true) } ?? Bundle.main.resourceURL! }
    static var bundledApp: URL { resources.appendingPathComponent("app", isDirectory: true) }
    static var node: URL { resources.appendingPathComponent("node") }
}

// MARK: - Versions

struct Version: Comparable, CustomStringConvertible {
    let parts: [Int]
    init?(_ s: String) {
        let clean = s.trimmingCharacters(in: .whitespaces).trimmingCharacters(in: CharacterSet(charactersIn: "vV"))
        let p = clean.split(separator: ".").map { Int($0.prefix { $0.isNumber }) ?? 0 }
        guard !p.isEmpty else { return nil }
        parts = p + Array(repeating: 0, count: max(0, 3 - p.count))
    }
    static func < (a: Version, b: Version) -> Bool {
        for i in 0..<max(a.parts.count, b.parts.count) {
            let x = i < a.parts.count ? a.parts[i] : 0, y = i < b.parts.count ? b.parts[i] : 0
            if x != y { return x < y }
        }
        return false
    }
    var description: String { parts.map(String.init).joined(separator: ".") }
}

func codeVersion(at dir: URL) -> Version? {
    guard let d = try? Data(contentsOf: dir.appendingPathComponent("package.json")),
          let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
          let v = j["version"] as? String else { return nil }
    return Version(v)
}

let shellVersion = Version(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0.0")!
let updateRepo = (Bundle.main.object(forInfoDictionaryKey: "PTSUpdateRepo") as? String ?? "").trimmingCharacters(in: .whitespaces)

// MARK: - Server

final class Server {
    private(set) var process: Process?
    private(set) var port: UInt16 = preferredPort
    var url: URL { URL(string: "http://127.0.0.1:\(port)/")! }

    /// Copy the code shipped inside the .app into Application Support when it is newer than what is installed.
    func installBundledCodeIfNeeded() throws {
        let fm = FileManager.default
        let bundled = codeVersion(at: Paths.bundledApp)
        let installed = codeVersion(at: Paths.app)
        let stamp = { (d: URL) in (try? String(contentsOf: d.appendingPathComponent("BUILD"), encoding: .utf8)) ?? "" }
        let sameVersionNewBuild = installed != nil && bundled != nil && installed! == bundled! && stamp(Paths.bundledApp) != stamp(Paths.app) && !stamp(Paths.bundledApp).isEmpty
        if installed == nil || (bundled != nil && installed! < bundled!) || sameVersionNewBuild {
            try? fm.removeItem(at: Paths.app)
            try fm.copyItem(at: Paths.bundledApp, to: Paths.app)
        }
    }

    func start() throws {
        stop()
        port = Server.freePort(preferring: preferredPort)
        let p = Process()
        p.executableURL = Paths.node
        p.arguments = [Paths.app.appendingPathComponent("server.js").path]
        p.currentDirectoryURL = Paths.app
        var env = ProcessInfo.processInfo.environment
        env["PORT"] = String(port)
        env["HOST"] = "127.0.0.1"
        env["STATE_FILE"] = Paths.state.path
        env["PARENT_PID"] = String(ProcessInfo.processInfo.processIdentifier)
        p.environment = env
        if !FileManager.default.fileExists(atPath: Paths.log.path) { FileManager.default.createFile(atPath: Paths.log.path, contents: nil) }
        if let h = try? FileHandle(forWritingTo: Paths.log) { h.seekToEndOfFile(); p.standardOutput = h; p.standardError = h }
        try p.run()
        process = p
    }

    func stop() {
        guard let p = process else { return }
        if p.isRunning { p.terminate(); p.waitUntilExit() }
        process = nil
    }

    /// Wait until /healthz answers; returns the running code version.
    func waitUntilReady(timeout: TimeInterval = 15) async -> String? {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if let p = process, !p.isRunning { return nil }
            var req = URLRequest(url: url.appendingPathComponent("healthz")); req.timeoutInterval = 1
            if let (d, r) = try? await URLSession.shared.data(for: req), (r as? HTTPURLResponse)?.statusCode == 200,
               let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] { return j["version"] as? String ?? "?" }
            try? await Task.sleep(nanoseconds: 250_000_000)
        }
        return nil
    }

    static func freePort(preferring want: UInt16) -> UInt16 {
        func tryBind(_ port: UInt16) -> UInt16? {
            let fd = socket(AF_INET, SOCK_STREAM, 0); guard fd >= 0 else { return nil }
            defer { close(fd) }
            var addr = sockaddr_in(); addr.sin_family = sa_family_t(AF_INET); addr.sin_port = port.bigEndian
            addr.sin_addr.s_addr = inet_addr("127.0.0.1")
            let ok = withUnsafePointer(to: &addr) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
            guard ok == 0 else { return nil }
            var out = sockaddr_in(); var len = socklen_t(MemoryLayout<sockaddr_in>.size)
            _ = withUnsafeMutablePointer(to: &out) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(fd, $0, &len) } }
            return UInt16(bigEndian: out.sin_port)
        }
        return tryBind(want) ?? tryBind(0) ?? want
    }
}

// MARK: - Updater

struct Release { let version: Version; let notes: String; let page: URL?; let zip: URL?; let sha: URL?; let minShell: Version? }

enum UpdateError: LocalizedError {
    case notConfigured, noRelease, badAsset(String), checksum, badPackage, startFailed
    var errorDescription: String? {
        switch self {
        case .notConfigured: return "Updates aren't set up in this build (no GitHub repository configured)."
        case .noRelease: return "No published release was found. The repository may be private or have no releases yet."
        case .badAsset(let s): return "The release is missing \(s)."
        case .checksum: return "The download didn't match its published checksum, so it was not installed."
        case .badPackage: return "The downloaded update is incomplete, so it was not installed."
        case .startFailed: return "The new version failed to start, so the previous version was restored."
        }
    }
}

final class Updater {
    static func latest() async throws -> Release {
        // `defaults write app.papertradingsandbox.mac updateFeed <url>` points at a test feed in GitHub's release format.
        let feed = UserDefaults.standard.string(forKey: "updateFeed").flatMap(URL.init)
        guard feed != nil || !updateRepo.isEmpty else { throw UpdateError.notConfigured }
        var req = URLRequest(url: feed ?? URL(string: "https://api.github.com/repos/\(updateRepo)/releases/latest")!)
        req.setValue("PaperTradingSandbox/\(shellVersion)", forHTTPHeaderField: "User-Agent")
        req.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        req.timeoutInterval = 15
        let (d, r) = try await URLSession.shared.data(for: req)
        guard (r as? HTTPURLResponse)?.statusCode == 200, let j = try JSONSerialization.jsonObject(with: d) as? [String: Any],
              let tag = j["tag_name"] as? String, let v = Version(tag) else { throw UpdateError.noRelease }
        let assets = (j["assets"] as? [[String: Any]]) ?? []
        func asset(_ name: String) -> URL? { (assets.first { ($0["name"] as? String) == name }?["browser_download_url"] as? String).flatMap(URL.init) }
        let body = j["body"] as? String ?? ""
        // A release note line like "min-app: 1.1.0" means the native shell itself must be re-downloaded.
        let minShell = body.split(separator: "\n").first { $0.lowercased().hasPrefix("min-app:") }.flatMap { Version(String($0.dropFirst(8))) }
        return Release(version: v, notes: body, page: (j["html_url"] as? String).flatMap(URL.init), zip: asset("app-update.zip"), sha: asset("app-update.zip.sha256"), minShell: minShell)
    }

    /// Download, verify, unpack, swap in, restart. Rolls back if the new code doesn't come up.
    static func install(_ rel: Release, server: Server) async throws -> String {
        guard let zipURL = rel.zip else { throw UpdateError.badAsset("app-update.zip") }
        guard let shaURL = rel.sha else { throw UpdateError.badAsset("app-update.zip.sha256") }
        let fm = FileManager.default
        let work = fm.temporaryDirectory.appendingPathComponent("pts-update-\(UUID().uuidString)", isDirectory: true)
        try fm.createDirectory(at: work, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: work) }

        let (zipTmp, _) = try await URLSession.shared.download(from: zipURL)
        let (shaData, _) = try await URLSession.shared.data(from: shaURL)
        let zipData = try Data(contentsOf: zipTmp)
        let expected = String(decoding: shaData, as: UTF8.self).split(whereSeparator: { $0 == " " || $0 == "\n" }).first.map(String.init)?.lowercased() ?? ""
        let actual = SHA256.hash(data: zipData).map { String(format: "%02x", $0) }.joined()
        guard expected.count == 64, expected == actual else { throw UpdateError.checksum }

        let zipFile = work.appendingPathComponent("u.zip"); try zipData.write(to: zipFile)
        let out = work.appendingPathComponent("x", isDirectory: true)
        let ditto = Process(); ditto.executableURL = URL(fileURLWithPath: "/usr/bin/ditto")
        ditto.arguments = ["-x", "-k", zipFile.path, out.path]
        try ditto.run(); ditto.waitUntilExit()
        let root = out.appendingPathComponent("app", isDirectory: true)
        guard ditto.terminationStatus == 0,
              fm.fileExists(atPath: root.appendingPathComponent("server.js").path),
              fm.fileExists(atPath: root.appendingPathComponent("public/index.html").path),
              codeVersion(at: root) != nil else { throw UpdateError.badPackage }

        server.stop()
        try? fm.removeItem(at: Paths.previous)
        try fm.moveItem(at: Paths.app, to: Paths.previous)
        try fm.moveItem(at: root, to: Paths.app)
        do { try server.start() } catch {}
        if let v = await server.waitUntilReady() { return v }
        // roll back
        server.stop()
        try? fm.removeItem(at: Paths.app)
        try? fm.moveItem(at: Paths.previous, to: Paths.app)
        try? server.start()
        _ = await server.waitUntilReady()
        throw UpdateError.startFailed
    }
}

