plugins {
    id("com.android.application")
    // START: FlutterFire Configuration
    id("com.google.gms.google-services")
    // END: FlutterFire Configuration
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "io.octomatica.sfa"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        // flutter_local_notifications schedules with java.time (reminder at the end of the day,
        // ADR-0046): desugared for the older Android versions.
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "io.octomatica.sfa"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        // Android 10+ (RFC-1); sentry_flutter 10 needs at least API 26.
        minSdk = 29
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    // App identity per Flutter flavor (`--flavor`, default in pubspec.yaml: production). The API
    // address and the Sentry environment come from `--dart-define-from-file=config/<env>.json`.
    // The flavor names match the Xcode schemes in ios/Runner.xcodeproj.
    flavorDimensions += "environment"
    productFlavors {
        create("production") {
            dimension = "environment"
            manifestPlaceholders["appLabel"] = "sfa"
        }
        // Test builds for the owner's phones, next to the normal app (RFC-3, ADR-0013).
        create("staging") {
            dimension = "environment"
            applicationIdSuffix = ".staging"
            manifestPlaceholders["appLabel"] = "SFA Staging"
        }
    }

    // The release key of the tester builds (ADR-0090, ADR-0095): a keystore on the owner's machine,
    // its path in SFA_UPLOAD_KEYSTORE, passwords and alias from the environment (tool/release.sh asks);
    // never in the repository. Without it a release build is signed with this machine's debug key
    // (local builds, the CI check), and fastlane refuses to send such a build to testers.
    val uploadKeystore = System.getenv("SFA_UPLOAD_KEYSTORE").orEmpty()
    signingConfigs {
        if (uploadKeystore.isNotEmpty()) {
            create("upload") {
                storeFile = file(uploadKeystore)
                storePassword = System.getenv("SFA_UPLOAD_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("SFA_UPLOAD_KEY_ALIAS")
                keyPassword = System.getenv("SFA_UPLOAD_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName(if (uploadKeystore.isNotEmpty()) "upload" else "debug")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
    // FileProvider for files of the messenger (ADR-0114 p. 3); already in the tree via plugins.
    implementation("androidx.core:core-ktx:1.13.1")
}
