# Keep kotlinx.serialization generated serializers and Retrofit interface methods intact under R8.
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt

-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.miniairbnb.app.data.**$$serializer { *; }
-keepclassmembers class com.miniairbnb.app.data.** {
    *** Companion;
}
-keepclasseswithmembers class com.miniairbnb.app.data.** {
    kotlinx.serialization.KSerializer serializer(...);
}
