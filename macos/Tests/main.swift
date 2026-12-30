// Updater test: real install, tampered download, and rollback, against a local feed.
// Run: macos/test-updater.sh
import Foundation

var failures = 0
func check(_ ok: Bool, _ what: String) { print(ok ? "  ✓ \(what)" : "  ✗ \(what)"); if !ok { failures += 1 } }
func get(_ url: URL) async -> String? { (try? await URLSession.shared.data(from: url)).map { String(decoding: $0.0, as: UTF8.self) } }
let feedBase = ProcessInfo.processInfo.environment["FEED"]!

let server = Server()
Task {
    print("1. First launch installs the bundled code")
    try server.installBundledCodeIfNeeded(); try server.start()
    check(await server.waitUntilReady() == "1.0.0", "server runs bundled version 1.0.0")
    var put = URLRequest(url: server.url.appendingPathComponent("api/state")); put.httpMethod = "PUT"
    put.httpBody = #"{"created":1,"trades":[{"s":"SPY","q":1,"px":700,"t":1}],"saved":5}"#.data(using: .utf8)
    _ = try? await URLSession.shared.data(for: put)

    print("2. Update check finds the newer release")
    UserDefaults.standard.set("\(feedBase)/latest.json", forKey: "updateFeed")
    let rel = try await Updater.latest()
    check(rel.version.description == "1.0.1", "latest release is 1.0.1 (got \(rel.version))")

    print("3. Install downloads, verifies, swaps in and restarts")
    let v = try await Updater.install(rel, server: server)
    check(v == "1.0.1", "server now reports 1.0.1")
    let page = await get(server.url) ?? ""
    check(page.contains("v1.0.1 test build"), "new web files are served")
    check(codeVersion(at: Paths.previous)?.description == "1.0.0", "previous version kept for rollback")
    let state = await get(server.url.appendingPathComponent("api/state")) ?? ""
    check(state.contains("\"SPY\""), "portfolio survived the update")

    print("4. Tampered download is refused")
    UserDefaults.standard.set("\(feedBase)/latest-bad.json", forKey: "updateFeed")
    do { _ = try await Updater.install(try await Updater.latest(), server: server); check(false, "tampered update rejected") }
    catch { check((error as? UpdateError).map { if case .checksum = $0 { return true } else { return false } } ?? false, "tampered update rejected: \(error.localizedDescription)") }
    check(codeVersion(at: Paths.app)?.description == "1.0.1", "installed code unchanged (1.0.1)")

    print("5. A release that fails to start is rolled back")
    UserDefaults.standard.set("\(feedBase)/latest-broken.json", forKey: "updateFeed")
    do { _ = try await Updater.install(try await Updater.latest(), server: server); check(false, "broken update rolled back") }
    catch { check((error as? UpdateError).map { if case .startFailed = $0 { return true } else { return false } } ?? false, "broken update rolled back: \(error.localizedDescription)") }
    check(await server.waitUntilReady() == "1.0.1", "1.0.1 is running again after rollback")

    UserDefaults.standard.removeObject(forKey: "updateFeed")
    server.stop()
    print(failures == 0 ? "\nAll updater tests passed." : "\n\(failures) check(s) failed.")
    exit(failures == 0 ? 0 : 1)
}
RunLoop.main.run()
