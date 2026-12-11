package dev.bintier.android

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** 一个已导入的网络。`toml` 里含密钥，落盘时整体加密。 */
data class Net(val id: String, val name: String, val toml: String)

/**
 * 多网络配置存储。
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

    private fun read(ctx: Context): Pair<List<Net>, String?> {
        val blob = prefs(ctx).getString(KEY_BLOB, null) ?: return emptyList<Net>() to null
        val raw = runCatching {
            val all = Base64.decode(blob, Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, all.copyOfRange(0, IV_LEN)))
            String(cipher.doFinal(all.copyOfRange(IV_LEN, all.size)), Charsets.UTF_8)
        }.getOrNull() ?: return emptyList<Net>() to null

        val obj = runCatching { JSONObject(raw) }.getOrNull() ?: return emptyList<Net>() to null
        val arr = obj.optJSONArray("nets") ?: JSONArray()
        val nets = (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val toml = o.optString("toml")
            if (toml.isEmpty()) null else Net(o.optString("id"), o.optString("name"), toml)
        }
        return nets to obj.optString("selected").ifEmpty { null }
    }

    private fun write(ctx: Context, nets: List<Net>, selected: String?) {
        val arr = JSONArray()
        nets.forEach { n ->
            arr.put(JSONObject().put("id", n.id).put("name", n.name).put("toml", n.toml))
        }
        val payload = JSONObject().put("nets", arr).put("selected", selected ?: "")
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secretKey())
        val body = cipher.doFinal(payload.toString().toByteArray(Charsets.UTF_8))
        prefs(ctx).edit()
            .putString(KEY_BLOB, Base64.encodeToString(cipher.iv + body, Base64.NO_WRAP))
            .apply()
    }

    fun list(ctx: Context): List<Net> = read(ctx).first

    fun selectedId(ctx: Context): String? = read(ctx).second

    fun current(ctx: Context): Net? {
        val (nets, selected) = read(ctx)
        return nets.firstOrNull { it.id == selected } ?: nets.firstOrNull()
    }

    /** 同名网络覆盖更新，不重复添加。 */
    fun add(ctx: Context, toml: String): Net {
        val name = Invite.networkNameOf(toml)
        val id = name + "#" + toml.hashCode().toString(16)
        val (nets, selected) = read(ctx)
        val next = nets.filterNot { it.id == id || it.name == name } + Net(id, name, toml)
        write(ctx, next, id)
        return next.first { it.id == id }
    }

    fun select(ctx: Context, id: String) {
        val (nets, selected) = read(ctx)
        if (nets.none { it.id == id }) return
        write(ctx, nets, id.ifEmpty { selected })
    }

    fun remove(ctx: Context, id: String) {
        val (nets, selected) = read(ctx)
        val next = nets.filterNot { it.id == id }
        write(ctx, next, if (selected == id) next.firstOrNull()?.id else selected)
    }

    /** 编辑已有网络：保持 id 与选中状态不变。 */
    fun update(ctx: Context, id: String, toml: String) {
        val (nets, selected) = read(ctx)
        val next = nets.map { if (it.id == id) Net(id, Invite.networkNameOf(toml), toml) else it }
        write(ctx, next, selected)
    }

    fun clear(ctx: Context) {
        prefs(ctx).edit().remove(KEY_BLOB).apply()
    }
}
