// Paper Trading Sandbox — native macOS shell.
// Runs the bundled Node server on 127.0.0.1, shows it in a WKWebView, and updates the app's
// code (server + web files) from GitHub Releases with checksum verification and rollback.

import AppKit
import WebKit
import CryptoKit


// MARK: - App

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, NSToolbarDelegate, WKScriptMessageHandler {
    var window: NSWindow!
    var web: WKWebView!
    let server = Server()
    var updateButton: NSButton!
    var statusLabel: NSTextField!
    var autoItem: NSMenuItem!
    var available: Release?
    var busy = false
    var autoInstall: Bool {
        get { UserDefaults.standard.object(forKey: "autoInstall") as? Bool ?? false }
        set { UserDefaults.standard.set(newValue, forKey: "autoInstall") }
    }

    func applicationDidFinishLaunching(_ n: Notification) {
        buildMenu()
        buildWindow()
        Task { @MainActor in await self.boot() }
    }

    @MainActor func boot() async {
        do { try server.installBundledCodeIfNeeded(); try server.start() }
        catch { return fail("Couldn't start the price server: \(error.localizedDescription)") }
        guard let v = await server.waitUntilReady() else { return fail("The price server didn't start. Details are in \(Paths.log.path)") }
        setStatus("Version \(v)")
        web.load(URLRequest(url: server.url))
        try? await Task.sleep(nanoseconds: 4_000_000_000)
        await checkForUpdates(userInitiated: false)
        // keep checking while the app stays open
        Timer.scheduledTimer(withTimeInterval: 6 * 3600, repeats: true) { [weak self] _ in Task { @MainActor in await self?.checkForUpdates(userInitiated: false) } }
    }

    @MainActor func fail(_ msg: String) {
        web.loadHTMLString("<body style='font:16px -apple-system;padding:40px;color:#c8371e'><h2>Something went wrong</h2><p>\(msg.replacingOccurrences(of: "<", with: "&lt;"))</p></body>", baseURL: nil)
    }

    func buildWindow() {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        cfg.userContentController.add(self, name: "pts")
        web = WKWebView(frame: .zero, configuration: cfg)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.setValue(false, forKey: "drawsBackground")
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 860), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = appName
        window.minSize = NSSize(width: 420, height: 500)
        window.contentView = web
        window.setFrameAutosaveName("MainWindow")
        if window.frame.origin == .zero { window.center() }
        let tb = NSToolbar(identifier: "main"); tb.delegate = self; tb.displayMode = .iconAndLabel
        window.toolbar = tb
        window.toolbarStyle = .unified
        window.makeKeyAndOrderFront(nil)
        web.loadHTMLString("<body style='font:15px -apple-system;display:grid;place-items:center;height:90vh;color:#888;background:transparent'>Starting live prices…</body>", baseURL: nil)
    }

    // Toolbar: status text + Update button
    func toolbarAllowedItemIdentifiers(_ t: NSToolbar) -> [NSToolbarItem.Identifier] { [.flexibleSpace, .init("status"), .init("update"), .init("reload")] }
    func toolbarDefaultItemIdentifiers(_ t: NSToolbar) -> [NSToolbarItem.Identifier] { [.flexibleSpace, .init("status"), .init("reload"), .init("update")] }
    func toolbar(_ t: NSToolbar, itemForItemIdentifier id: NSToolbarItem.Identifier, willBeInsertedIntoToolbar f: Bool) -> NSToolbarItem? {
        let item = NSToolbarItem(itemIdentifier: id)
        switch id.rawValue {
        case "status":
            statusLabel = NSTextField(labelWithString: "Starting…"); statusLabel.textColor = .secondaryLabelColor; statusLabel.font = .systemFont(ofSize: 12)
            item.view = statusLabel; item.label = "Version"
        case "reload":
            let b = NSButton(title: "Reload", image: NSImage(systemSymbolName: "arrow.clockwise", accessibilityDescription: "Reload")!, target: self, action: #selector(reload))
            b.bezelStyle = .texturedRounded; item.view = b; item.label = "Reload"; item.toolTip = "Reload the page (⌘R)"
        case "update":
            updateButton = NSButton(title: "Check for Updates", image: NSImage(systemSymbolName: "arrow.down.circle", accessibilityDescription: "Update")!, target: self, action: #selector(updateClicked))
            updateButton.imagePosition = .imageLeading; updateButton.bezelStyle = .texturedRounded
            item.view = updateButton; item.label = "Update"; item.toolTip = "Check GitHub for a newer version and install it"
        default: return nil
        }
        return item
    }

    func setStatus(_ s: String) { statusLabel?.stringValue = s; pushState() }
    var updateLabel = "Check for Updates", updateHot = false
    func setUpdate(_ label: String, hot: Bool = false) {
        updateLabel = label; updateHot = hot
        updateButton?.title = label; updateButton?.contentTintColor = hot ? .systemRed : nil
        pushState()
    }
    /// Mirror the update state into the page's own Update button (visible even in full screen).
    func pushState() {
        let j = try? JSONSerialization.data(withJSONObject: ["label": updateLabel, "hot": updateHot, "busy": busy, "status": statusLabel?.stringValue ?? "", "auto": autoInstall])
        if let j, let str = String(data: j, encoding: .utf8) { web?.evaluateJavaScript("window.ptsUpdateState && window.ptsUpdateState(\(str))") }
    }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let cmd = m.body as? String else { return }
        if cmd == "update" { updateClicked() }
        if cmd == "ready" { pushState() }
        if cmd == "toggleAuto" { toggleAuto() }
    }
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { pushState() }

    func buildMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem(); main.addItem(appItem)
        let am = NSMenu()
        am.addItem(withTitle: "About \(appName)", action: #selector(about), keyEquivalent: "")
        am.addItem(.separator())
        am.addItem(withTitle: "Check for Updates…", action: #selector(updateClicked), keyEquivalent: "u")
        autoItem = am.addItem(withTitle: "Install Updates Automatically", action: #selector(toggleAuto), keyEquivalent: "")
        autoItem.state = autoInstall ? .on : .off
        am.addItem(withTitle: "Show Data Folder", action: #selector(showData), keyEquivalent: "")
        am.addItem(.separator())
        am.addItem(withTitle: "Hide \(appName)", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        am.addItem(withTitle: "Quit \(appName)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = am

        let editItem = NSMenuItem(); main.addItem(editItem)
        let em = NSMenu(title: "Edit")
        em.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        em.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        em.addItem(.separator())
        em.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        em.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        em.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        em.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = em

        let viewItem = NSMenuItem(); main.addItem(viewItem)
        let vm = NSMenu(title: "View")
        vm.addItem(withTitle: "Trade", action: #selector(goTrade), keyEquivalent: "1")
        vm.addItem(withTitle: "Research", action: #selector(goResearch), keyEquivalent: "2")
        vm.addItem(.separator())
        vm.addItem(withTitle: "Reload", action: #selector(reload), keyEquivalent: "r")
        vm.addItem(withTitle: "Actual Size", action: #selector(zoomReset), keyEquivalent: "0")
        vm.addItem(withTitle: "Zoom In", action: #selector(zoomIn), keyEquivalent: "+")
        vm.addItem(withTitle: "Zoom Out", action: #selector(zoomOut), keyEquivalent: "-")
        viewItem.submenu = vm

        let winItem = NSMenuItem(); main.addItem(winItem)
        let wm = NSMenu(title: "Window")
        wm.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        wm.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        winItem.submenu = wm
        NSApp.windowsMenu = wm
        NSApp.mainMenu = main
    }

    @objc func about() {
        let code = codeVersion(at: Paths.app)?.description ?? "?"
        NSApp.orderFrontStandardAboutPanel(options: [.applicationVersion: "App \(shellVersion) · code \(code)",
            .credits: NSAttributedString(string: "Pretend-money stock trading with live prices from Yahoo Finance.\nUpdates from: \(updateRepo.isEmpty ? "not configured" : "github.com/" + updateRepo)\nNot investment advice.")])
    }
    @objc func showData() { NSWorkspace.shared.activateFileViewerSelecting([Paths.state.path, Paths.support.path].compactMap { FileManager.default.fileExists(atPath: $0) ? URL(fileURLWithPath: $0) : nil }) }
    @objc func toggleAuto() { autoInstall.toggle(); autoItem.state = autoInstall ? .on : .off; pushState(); if autoInstall { Task { @MainActor in await checkForUpdates(userInitiated: false) } } }
    @objc func reload() { web.reload() }
    @objc func goTrade() { web.evaluateJavaScript("location.hash='trade'") }
    @objc func goResearch() { web.evaluateJavaScript("location.hash='research'") }
    @objc func zoomReset() { web.pageZoom = 1 }
    @objc func zoomIn() { web.pageZoom = min(2, web.pageZoom + 0.1) }
    @objc func zoomOut() { web.pageZoom = max(0.5, web.pageZoom - 0.1) }

    @objc func updateClicked() {
        Task { @MainActor in
            if let rel = available { await self.install(rel, ask: false) } else { await self.checkForUpdates(userInitiated: true) }
        }
    }

    @MainActor func checkForUpdates(userInitiated: Bool) async {
        guard !busy else { return }
        busy = true; updateButton?.isEnabled = false; setUpdate("Checking…")
        defer { busy = false; updateButton?.isEnabled = true; pushState() }
        let current = codeVersion(at: Paths.app) ?? Version("0.0.0")!
        do {
            let rel = try await Updater.latest()
            if let need = rel.minShell, shellVersion < need {
                setUpdate("New App Download", hot: true)
                if userInitiated { alertShellUpdate(rel) }
                return
            }
            if current < rel.version {
                available = rel
                setUpdate("Update to \(rel.version)", hot: true)
                if autoInstall { await install(rel, ask: false) }
                else if userInitiated { await install(rel, ask: true) }
            } else {
                available = nil
                setUpdate("Check for Updates")
                setStatus("Version \(current) · up to date")
                if userInitiated { info("You're up to date", "Version \(current) is the newest release.") }
            }
        } catch {
            setUpdate("Check for Updates")
            if userInitiated { info("Couldn't check for updates", error.localizedDescription) }
            else { setStatus("Version \(current)") }
        }
    }

    @MainActor func install(_ rel: Release, ask: Bool) async {
        if ask {
            let a = NSAlert(); a.messageText = "Version \(rel.version) is available"
            a.informativeText = (rel.notes.isEmpty ? "" : String(rel.notes.prefix(600)) + "\n\n") + "Your portfolio is kept. The app restarts its price server, which takes a few seconds."
            a.addButton(withTitle: "Install Now"); a.addButton(withTitle: "Later")
            guard a.runModal() == .alertFirstButtonReturn else { return }
        }
        busy = true; updateButton?.isEnabled = false; setUpdate("Installing…")
        defer { busy = false; updateButton?.isEnabled = true; pushState() }
        do {
            let v = try await Updater.install(rel, server: server)
            available = nil
            setUpdate("Check for Updates")
            setStatus("Version \(v) · just updated")
            web.load(URLRequest(url: server.url))
        } catch {
            setUpdate("Check for Updates")
            info("Update not installed", error.localizedDescription)
            web.load(URLRequest(url: server.url))
        }
    }

    @MainActor func alertShellUpdate(_ rel: Release) {
        let a = NSAlert(); a.messageText = "A new version of the app itself is available"
        a.informativeText = "Version \(rel.version) needs a fresh download of \(appName). Open the download page?"
        a.addButton(withTitle: "Open Download Page"); a.addButton(withTitle: "Later")
        if a.runModal() == .alertFirstButtonReturn, let u = rel.page { NSWorkspace.shared.open(u) }
    }

    func info(_ title: String, _ text: String) { let a = NSAlert(); a.messageText = title; a.informativeText = text; a.runModal() }

    // Open outside links in the default browser; keep the app on its own server.
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let u = a.request.url, let h = u.host, h != "127.0.0.1", ["http", "https"].contains(u.scheme ?? "") {
            NSWorkspace.shared.open(u); decisionHandler(.cancel); return
        }
        decisionHandler(.allow)
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url { NSWorkspace.shared.open(u) }
        return nil
    }
    // Page dialogs (the "Start over?" dialog is in-page, but support native ones too)
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = m; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel"); completionHandler(a.runModal() == .alertFirstButtonReturn)
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { w.reload() }

    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ n: Notification) { server.stop() }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.activate(ignoringOtherApps: true)
app.run()
