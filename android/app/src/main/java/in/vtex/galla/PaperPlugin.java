package in.vtex.galla;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.print.PdfMaker;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.journeyapps.barcodescanner.ScanOptions;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** What a web page cannot do inside an Android app: print, make PDFs, save files, share and scan. */
@CapacitorPlugin(name = "Paper")
public class PaperPlugin extends Plugin {

    private static int mils(double mm) {
        return (int) Math.round(mm / 25.4 * 1000);
    }

    private PrintAttributes paper(PluginCall call) {
        double w = call.getDouble("width", 210.0), h = call.getDouble("height", 297.0);
        PrintAttributes.MediaSize size = w == 210 && h == 297 ? PrintAttributes.MediaSize.ISO_A4
            : w == 148 && h == 210 ? PrintAttributes.MediaSize.ISO_A5
            : w == 297 && h == 210 ? PrintAttributes.MediaSize.ISO_A4.asLandscape()
            : new PrintAttributes.MediaSize("galla", "Galla", mils(w), mils(h));
        return new PrintAttributes.Builder()
            .setMediaSize(size)
            .setResolution(new PrintAttributes.Resolution("galla", "Galla", 300, 300))
            .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
            .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
            .build();
    }

    private String name(PluginCall call) {
        return call.getString("name", "Galla").replaceAll("[\\\\/:*?\"<>|]+", "-");
    }

    private File temp(String name) throws IOException {
        File dir = new File(getContext().getCacheDir(), "share");
        if (!dir.exists() && !dir.mkdirs()) throw new IOException("No space");
        return new File(dir, name);
    }

    @PluginMethod
    public void print(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            PrintManager m = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
            if (m == null) {
                call.reject("This phone cannot print.");
                return;
            }
            m.print(name(call), getBridge().getWebView().createPrintDocumentAdapter(name(call)), paper(call));
            call.resolve();
        });
    }

    /** Makes a PDF of what is on the page, then saves it in Downloads or opens the share list. */
    @PluginMethod
    public void pdf(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                String name = name(call) + ".pdf";
                File file = temp(name);
                ParcelFileDescriptor out = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE | ParcelFileDescriptor.MODE_READ_WRITE);
                PdfMaker.make(getBridge().getWebView().createPrintDocumentAdapter(name), paper(call), out, error -> {
                    try {
                        out.close();
                    } catch (IOException ignored) {
                        // The file was already closed
                    }
                    if (error != null) call.reject(error);
                    else if (Boolean.TRUE.equals(call.getBoolean("share", false))) share(call, file);
                    else save(call, file, name, "application/pdf");
                });
            } catch (Exception e) {
                call.reject("The PDF could not be made.", e);
            }
        });
    }

    private void share(PluginCall call, File file) {
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
        Intent i = new Intent(Intent.ACTION_SEND)
            .setType("application/pdf")
            .putExtra(Intent.EXTRA_STREAM, uri)
            .putExtra(Intent.EXTRA_TEXT, call.getString("text", ""))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        i.setClipData(android.content.ClipData.newRawUri(file.getName(), uri));
        getActivity().startActivity(Intent.createChooser(i, null));
        call.resolve();
    }

    /** Saves a text file, such as a report for Excel or a backup. */
    @PluginMethod
    public void save(PluginCall call) {
        try {
            String name = name(call);
            File file = temp(name);
            try (OutputStream o = new FileOutputStream(file)) {
                o.write(call.getString("text", "").getBytes(StandardCharsets.UTF_8));
            }
            save(call, file, name, call.getString("type", "text/plain"));
        } catch (Exception e) {
            call.reject("The file could not be saved.", e);
        }
    }

    private void save(PluginCall call, File file, String name, String type) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            // Older phones: Android asks where to keep it, so no storage permission is needed.
            call.getData().put("file", file.getAbsolutePath());
            startActivityForResult(call, new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type).putExtra(Intent.EXTRA_TITLE, name), "placeChosen");
            return;
        }
        ContentResolver r = getContext().getContentResolver();
        ContentValues v = new ContentValues();
        v.put(MediaStore.Downloads.DISPLAY_NAME, name);
        v.put(MediaStore.Downloads.MIME_TYPE, type);
        v.put(MediaStore.Downloads.IS_PENDING, 1);
        Uri uri = r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
        try {
            copy(file, uri);
            v.clear();
            v.put(MediaStore.Downloads.IS_PENDING, 0);
            r.update(uri, v, null, null);
            call.resolve(new JSObject().put("where", "Downloads"));
        } catch (Exception e) {
            if (uri != null) r.delete(uri, null, null);
            call.reject("The file could not be saved.", e);
        }
    }

    @ActivityCallback
    private void placeChosen(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.resolve(new JSObject().put("where", ""));
            return;
        }
        try {
            copy(new File(call.getString("file")), data.getData());
            call.resolve(new JSObject().put("where", "the folder you chose"));
        } catch (Exception e) {
            call.reject("The file could not be saved.", e);
        }
    }

    private void copy(File from, Uri to) throws IOException {
        if (to == null) throw new IOException("No place to save");
        try (InputStream in = new FileInputStream(from); OutputStream o = getContext().getContentResolver().openOutputStream(to)) {
            if (o == null) throw new IOException("No place to save");
            byte[] b = new byte[16384];
            int n;
            while ((n = in.read(b)) > 0) o.write(b, 0, n);
        }
    }

    /** Opens WhatsApp, the phone's dialler or a UPI app. */
    @PluginMethod
    public void open(PluginCall call) {
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(call.getString("url", ""))));
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("No app on this phone can open this.");
        }
    }

    @PluginMethod
    public void scan(PluginCall call) {
        ScanOptions o = new ScanOptions().setPrompt("Hold the barcode in front of the camera").setBeepEnabled(true).setOrientationLocked(false);
        startActivityForResult(call, o.createScanIntent(getContext()), "scanned");
    }

    @ActivityCallback
    private void scanned(PluginCall call, ActivityResult result) {
        if (call == null) return;
        String code = result.getData() == null ? null : result.getData().getStringExtra("SCAN_RESULT");
        call.resolve(new JSObject().put("code", code == null ? "" : code));
    }

    /** Android's own contact list opens, and only the chosen name comes back. No contacts permission is needed. */
    @PluginMethod
    public void contact(PluginCall call) {
        try {
            startActivityForResult(call, new Intent(Intent.ACTION_PICK, ContactsContract.CommonDataKinds.Phone.CONTENT_URI), "contactChosen");
        } catch (ActivityNotFoundException e) {
            call.reject("This phone has no contact list.");
        }
    }

    @ActivityCallback
    private void contactChosen(PluginCall call, ActivityResult result) {
        if (call == null) return;
        String name = "", phone = "";
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (uri != null) {
            String[] want = { ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER };
            try (Cursor c = getContext().getContentResolver().query(uri, want, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    name = c.getString(0);
                    phone = c.getString(1);
                }
            } catch (Exception e) {
                call.reject("This contact could not be read.", e);
                return;
            }
        }
        call.resolve(new JSObject().put("name", name == null ? "" : name).put("phone", phone == null ? "" : phone));
    }

    /** Asks for the phone's fingerprint, PIN or pattern. A phone without a lock opens at once. */
    @SuppressWarnings("deprecation")
    @PluginMethod
    public void unlock(PluginCall call) {
        KeyguardManager k = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
        Intent ask = k == null ? null : k.createConfirmDeviceCredentialIntent("Galla", "Unlock to see your bills");
        if (ask == null) call.resolve(new JSObject().put("ok", true).put("secure", false));
        else startActivityForResult(call, ask, "unlocked");
    }

    @ActivityCallback
    private void unlocked(PluginCall call, ActivityResult result) {
        if (call != null) call.resolve(new JSObject().put("ok", result.getResultCode() == Activity.RESULT_OK));
    }
}
