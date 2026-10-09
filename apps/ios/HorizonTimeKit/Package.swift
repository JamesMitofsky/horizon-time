// swift-tools-version: 6.0
// Horizon Time in Swift: the sun math and readings the app is built on, with
// nothing but Foundation, so its tests run under `swift test` on macOS and in
// CI on Linux without a simulator.
import PackageDescription

let package = Package(
  name: "HorizonTimeKit",
  platforms: [.iOS(.v17), .macOS(.v14)],
  products: [
    .library(name: "HorizonTimeKit", targets: ["HorizonTimeKit"])
  ],
  targets: [
    .target(name: "HorizonTimeKit"),
    .testTarget(name: "HorizonTimeKitTests", dependencies: ["HorizonTimeKit"]),
  ]
)
