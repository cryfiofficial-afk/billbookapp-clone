package android.print;

import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;

/** Writes a print document straight to a PDF file. It is in this package because Android keeps these callbacks closed to other packages. */
public class PdfMaker {

    public interface Done {
        void finished(String error);
    }

    public static void make(PrintDocumentAdapter doc, PrintAttributes paper, ParcelFileDescriptor out, Done done) {
        doc.onStart();
        doc.onLayout(null, paper, new CancellationSignal(), new PrintDocumentAdapter.LayoutResultCallback() {
            @Override
            public void onLayoutFinished(PrintDocumentInfo info, boolean changed) {
                doc.onWrite(new PageRange[] { PageRange.ALL_PAGES }, out, new CancellationSignal(), new PrintDocumentAdapter.WriteResultCallback() {
                    @Override
                    public void onWriteFinished(PageRange[] pages) {
                        doc.onFinish();
                        done.finished(null);
                    }

                    @Override
                    public void onWriteFailed(CharSequence error) {
                        doc.onFinish();
                        done.finished("The PDF could not be made.");
                    }
                });
            }

            @Override
            public void onLayoutFailed(CharSequence error) {
                doc.onFinish();
                done.finished("The PDF could not be made.");
            }
        }, new Bundle());
    }
}
