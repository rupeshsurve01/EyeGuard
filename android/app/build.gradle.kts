import java.security.MessageDigest
import java.util.HexFormat

plugins {
    id("com.android.application") version "9.2.1"
    id("org.jetbrains.kotlin.plugin.compose") version "2.2.10"
}

abstract class StageModel : DefaultTask() {
    @get:InputFile abstract val model: RegularFileProperty
    @get:InputFile abstract val checksum: RegularFileProperty
    @get:OutputDirectory abstract val assets: DirectoryProperty

    @TaskAction fun stage() {
        val bytes = model.get().asFile.readBytes()
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        val expected = checksum.get().asFile.readText().substringBefore(" ")
        check(HexFormat.of().formatHex(digest) == expected) { "Shared face model checksum mismatch" }
        assets.file("face_landmarker.task").get().asFile.writeBytes(bytes)
    }
}

androidComponents.onVariants { variant ->
    val stage = tasks.register<StageModel>("stage${variant.name.replaceFirstChar { it.uppercase() }}Model") {
        val models = rootProject.layout.projectDirectory.dir("../shared/models")
        model.set(models.file("face_landmarker.task"))
        checksum.set(models.file("face_landmarker.task.sha256"))
    }
    variant.sources.assets?.addGeneratedSourceDirectory(stage, StageModel::assets)
}

android {
    namespace = "com.eyeguard.mobile"
    compileSdk {
        version = release(36) { minorApiLevel = 1 }
    }
    defaultConfig {
        applicationId = "com.eyeguard.mobile"
        minSdk = 26
        targetSdk = 36
        versionCode = 16
        versionName = "0.1.15"
    }
    // Only configure release signing when explicitly supplied by a release job.
    val signingFile = providers.environmentVariable("EYEGUARD_KEYSTORE")
    if (signingFile.isPresent) {
        signingConfigs.create("distribution") {
            storeFile = file(signingFile.get())
            storePassword = providers.environmentVariable("EYEGUARD_STORE_PASSWORD").get()
            keyAlias = providers.environmentVariable("EYEGUARD_KEY_ALIAS").get()
            keyPassword = providers.environmentVariable("EYEGUARD_KEY_PASSWORD").get()
        }
        buildTypes.getByName("release").signingConfig = signingConfigs.getByName("distribution")
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    androidResources { noCompress += "task" }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.08.01"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.lifecycle:lifecycle-service:2.9.2")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.2")
    implementation("androidx.camera:camera-camera2:1.5.0")
    implementation("androidx.camera:camera-lifecycle:1.5.0")
    implementation("androidx.camera:camera-view:1.5.0")
    implementation("com.google.mediapipe:tasks-vision:0.10.32")
    testImplementation("junit:junit:4.13.2")
}
