package dev.bintier.android

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * 网络配置（TOML，含网络密钥）的本地存储。
 *
 * 用 Android Keystore 里的 AES-GCM 密钥加密后写 SharedPreferences：
 * 密钥不出 Keystore，备份或 root 拿到文件也解不开。桌面端那套 DPAPI 在这里没有对应物。
 */
object ConfigStore {
    private const val PREFS = "bintier"
    private const val KEY_BLOB = "cfg_blob"
    private const val ALIAS = "bintier_config_key"
    private const val IV_LEN = 12

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun secretKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    fun save(ctx: Context, toml: String) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secretKey())
        val body = cipher.doFinal(toml.toByteArray(Charsets.UTF_8))
        prefs(ctx).edit()
            .putString(KEY_BLOB, Base64.encodeToString(cipher.iv + body, Base64.NO_WRAP))
            .apply()
    }

    fun load(ctx: Context): String? {
        val blob = prefs(ctx).getString(KEY_BLOB, null) ?: return null
        return runCatching {
            val all = Base64.decode(blob, Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, all.copyOfRange(0, IV_LEN)))
            String(cipher.doFinal(all.copyOfRange(IV_LEN, all.size)), Charsets.UTF_8)
        }.getOrNull()
    }

    fun clear(ctx: Context) {
        prefs(ctx).edit().remove(KEY_BLOB).apply()
    }
}
