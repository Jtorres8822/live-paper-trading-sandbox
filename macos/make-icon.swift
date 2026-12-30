// Draws the app icon (1024x1024 PNG): brick-red tile with a rising white price line.
import AppKit
let size = 1024.0
let img = NSImage(size: NSSize(width: size, height: size))
img.lockFocus()
let r = NSRect(x: 100, y: 100, width: 824, height: 824)
let tile = NSBezierPath(roundedRect: r, xRadius: 185, yRadius: 185)
NSGradient(starting: NSColor(red: 0.84, green: 0.25, blue: 0.14, alpha: 1), ending: NSColor(red: 0.62, green: 0.15, blue: 0.09, alpha: 1))!.draw(in: tile, angle: -90)
// grid lines
NSColor(white: 1, alpha: 0.15).setStroke()
for i in 1...3 { let y = 100 + 824.0 * Double(i) / 4; let g = NSBezierPath(); g.move(to: NSPoint(x: 180, y: y)); g.line(to: NSPoint(x: 844, y: y)); g.lineWidth = 6; g.stroke() }
// price line
let pts: [(Double, Double)] = [(190, 330), (300, 420), (390, 370), (480, 520), (570, 470), (660, 610), (740, 560), (834, 730)]
let line = NSBezierPath(); line.move(to: NSPoint(x: pts[0].0, y: pts[0].1))
for p in pts.dropFirst() { line.line(to: NSPoint(x: p.0, y: p.1)) }
line.lineWidth = 46; line.lineCapStyle = .round; line.lineJoinStyle = .round
NSColor.white.setStroke(); line.stroke()
let dot = NSBezierPath(ovalIn: NSRect(x: 834 - 48, y: 730 - 48, width: 96, height: 96)); NSColor.white.setFill(); dot.fill()
img.unlockFocus()
let rep = NSBitmapImageRep(data: img.tiffRepresentation!)!
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
