package com.mfw.appmeta;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.os.Looper;
import android.os.UserManager;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.lang.reflect.Method;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.io.InputStream;
import java.net.Proxy;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;

public final class MfwAppMetadata {
    private static final int ICON_SIZE = 64;
    private static final int MAX_APPS = 2048;
    private static final int MAX_ICONS = 40;

    private MfwAppMetadata() {}

    public static void main(String[] args) {
        try {
            if (args.length == 1 && "public-ip".equals(args[0])) {
                directAddress();
                return;
            }
            if (Looper.getMainLooper() == null) Looper.prepareMainLooper();
            if (args.length == 1 && ("inventory".equals(args[0]) || "inventory-uids".equals(args[0]) || "inventory-owner".equals(args[0]))) {
                inventory(systemContext(), !"inventory-uids".equals(args[0]), "inventory-owner".equals(args[0]));
                return;
            }
            JSONObject request = new JSONObject(readStdin());
            JSONArray apps = request.optJSONArray("apps");
            boolean icons = request.optBoolean("icons", false);
            JSONArray result = new JSONArray();
            if (apps == null || apps.length() > MAX_APPS || (icons && apps.length() > MAX_ICONS)) {
                throw new IllegalArgumentException("invalid app metadata request size");
            }
            Context base = systemContext();
            Map<Integer, PackageManager> managers = new HashMap<Integer, PackageManager>();
            for (int i = 0; i < apps.length(); i++) {
                JSONObject item = apps.optJSONObject(i);
                if (item == null) continue;
                String pkg = item.optString("package", "");
                int user = item.optInt("user", -1);
                if (!validPackage(pkg) || user < 0 || user > 21474) continue;
                JSONObject row = new JSONObject();
                row.put("package", pkg);
                row.put("user", user);
                String label = pkg;
                try {
                    PackageManager pm = managers.get(Integer.valueOf(user));
                    if (pm == null) {
                        Context userContext = user == 0 ? base : contextForUser(base, user);
                        pm = userContext.getPackageManager();
                        managers.put(Integer.valueOf(user), pm);
                    }
                    ApplicationInfo info = pm.getApplicationInfo(pkg, 0);
                    CharSequence loaded = info.loadLabel(pm);
                    if (loaded != null && loaded.length() > 0) label = loaded.toString();
                    if (icons) {
                        String png = iconData(info.loadIcon(pm));
                        if (png != null) row.put("icon", png);
                    }
                } catch (Throwable ignored) {
                    // Keep the package name as a safe display fallback for unavailable profiles/apps.
                }
                row.put("label", label);
                result.put(row);
            }
            JSONObject response = new JSONObject();
            response.put("apps", result);
            System.out.println(response.toString());
        } catch (Throwable error) {
            System.err.println("app metadata lookup failed: " + error.getClass().getSimpleName());
            System.exit(1);
        }
    }

    private static void directAddress() throws Exception {
        // Android's networking stack uses the current network's resolver, unlike static musl curl.
        HttpsURLConnection connection = (HttpsURLConnection) new URL("https://test.ipw.cn/").openConnection(Proxy.NO_PROXY);
        connection.setConnectTimeout(2500);
        connection.setReadTimeout(2000);
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setRequestProperty("Accept", "text/plain");
        try {
            if (connection.getResponseCode() != 200) throw new java.io.IOException("IP response status");
            try (InputStream in = connection.getInputStream()) {
                ByteArrayOutputStream value = new ByteArrayOutputStream();
                int ch;
                while ((ch = in.read()) != -1) {
                    if (value.size() >= 128) throw new java.io.IOException("IP response size");
                    value.write(ch);
                }
                System.out.println(value.toString("US-ASCII").trim());
            }
        } finally { connection.disconnect(); }
    }

    private static TreeSet<Integer> userIds(Context base) throws Exception {
        UserManager service = (UserManager) base.getSystemService(Context.USER_SERVICE);
        TreeSet<Integer> users = new TreeSet<Integer>();
        // getUserProfiles() only lists the caller's profile group, insufficient for UID resolution.
        List<?> infos = (List<?>) UserManager.class.getMethod("getUsers", boolean.class).invoke(service, true);
        for (Object info : infos) {
            int id = info.getClass().getField("id").getInt(info);
            if (id < 0 || id > 21474) throw new IllegalStateException("invalid user");
            users.add(id);
        }
        if (!users.contains(0) || users.size() > 4) throw new IllegalStateException("incomplete user inventory");
        return users;
    }

    private static void inventory(Context base, boolean labels, boolean ownerOnly) throws Exception {
        StringBuilder out = new StringBuilder();
        int total = 0;
        TreeSet<Integer> users = new TreeSet<Integer>();
        if (ownerOnly) users.add(0);
        else users = userIds(base);
        for (int user : users) {
            Context context = user == 0 ? base : contextForUser(base, user);
            PackageManager pm = context.getPackageManager();
            List<ApplicationInfo> apps = pm.getInstalledApplications(PackageManager.MATCH_DIRECT_BOOT_AWARE | PackageManager.MATCH_DIRECT_BOOT_UNAWARE);
            if (apps.isEmpty()) throw new IllegalStateException("empty package list");
            for (ApplicationInfo info : apps) {
                if (info.uid < 1 || info.uid / 100000 != user || !validPackage(info.packageName)) {
                    throw new IllegalStateException("unexpected package or UID");
                }
                if (++total > 8192) throw new IllegalStateException("too many packages");
                String label = info.packageName;
                if (labels) {
                    try {
                        CharSequence name = info.loadLabel(pm);
                        if (name != null && name.length() > 0) label = name.toString();
                    } catch (RuntimeException ignored) { /* The app may have just been removed. */ }
                    label = label.substring(0, Math.min(label.length(), 120)).replaceAll("[\\p{Cntrl}\\u2028\\u2029]", " ").trim();
                }
                out.append(info.uid).append('\t').append(info.packageName).append('\t')
                    .append((info.flags & ApplicationInfo.FLAG_SYSTEM) != 0 ? 1 : 0).append('\t')
                    .append(user).append('\t').append(label.isEmpty() ? info.packageName : label).append('\n');
            }
        }
        System.out.print(out.toString());
        if (System.out.checkError()) throw new java.io.IOException("inventory output");
    }

    private static Context systemContext() throws Exception {
        Class<?> activityThread = Class.forName("android.app.ActivityThread");
        Object thread;
        try {
            thread = activityThread.getMethod("systemMain").invoke(null);
        } catch (ReflectiveOperationException unavailable) {
            java.lang.reflect.Constructor<?> constructor = activityThread.getDeclaredConstructor();
            constructor.setAccessible(true);
            thread = constructor.newInstance();
        }
        Method getSystemContext = activityThread.getDeclaredMethod("getSystemContext");
        getSystemContext.setAccessible(true);
        return (Context) getSystemContext.invoke(thread);
    }

    private static Context contextForUser(Context base, int user) throws Exception {
        Class<?> userHandle = Class.forName("android.os.UserHandle");
        Method of = userHandle.getDeclaredMethod("of", int.class);
        of.setAccessible(true);
        Object handle = of.invoke(null, Integer.valueOf(user));
        Method create = Context.class.getDeclaredMethod("createContextAsUser", userHandle, int.class);
        create.setAccessible(true);
        return (Context) create.invoke(base, handle, Integer.valueOf(0));
    }

    private static String iconData(Drawable drawable) throws Exception {
        if (drawable == null) return null;
        Bitmap bitmap = Bitmap.createBitmap(ICON_SIZE, ICON_SIZE, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        drawable.setBounds(0, 0, ICON_SIZE, ICON_SIZE);
        drawable.draw(canvas);
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, output)) return null;
        byte[] bytes = output.toByteArray();
        bitmap.recycle();
        if (bytes.length == 0 || bytes.length > 32768) return null;
        return Base64.encodeToString(bytes, Base64.NO_WRAP);
    }

    private static String readStdin() throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[4096];
        int read;
        while ((read = System.in.read(buffer)) >= 0) {
            if (output.size() + read > 1048576) throw new IllegalArgumentException("request too large");
            output.write(buffer, 0, read);
        }
        return new String(output.toByteArray(), "UTF-8");
    }

    private static boolean validPackage(String value) {
        return value != null && value.length() <= 255 && value.matches("[A-Za-z_][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)*");
    }
}
