// swift-tools-version: 6.0
// Horizon Time in Swift: the sun math and readings the iOS app and the watch
// app (apps/watch) are built on, with nothing but Foundation, so its tests run
// under `swift test` on macOS and in CI on Linux without a simulator.
import PackageDescription

let package = Package(
  name: "HorizonTimeKit",
  platforms: [.iOS(.v17), .watchOS(.v10), .macOS(.v14)],
  products: [
    .library(name: "HorizonTimeKit", targets: ["HorizonTimeKit"])
  ],
  targets: [
    .target(name: "HorizonTimeKit"),
    .testTarget(name: "HorizonTimeKitTests", dependencies: ["HorizonTimeKit"]),
  ]
)
