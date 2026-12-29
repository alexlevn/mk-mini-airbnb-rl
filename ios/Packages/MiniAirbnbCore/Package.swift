// swift-tools-version: 6.0

import PackageDescription

let package = Package(
    name: "MiniAirbnbCore",
    platforms: [
        .iOS(.v18),
        .macOS(.v15),
    ],
    products: [
        .library(
            name: "MiniAirbnbCore",
            targets: ["MiniAirbnbCore"]
        )
    ],
    targets: [
        .target(
            name: "MiniAirbnbCore"
        ),
        .testTarget(
            name: "MiniAirbnbCoreTests",
            dependencies: ["MiniAirbnbCore"]
        ),
    ]
)
