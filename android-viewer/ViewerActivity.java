package org.qnadashboard.pdfviewer;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

public final class ViewerActivity extends Activity {
    private static final int PICK_PDF = 1;
    private static final String VIEWER_URL = "file:///android_asset/index.html?android=1";
    private ValueCallback<Uri[]> pendingFile;

    @Override
    public void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        WebView browser = new WebView(this);
        browser.getSettings().setJavaScriptEnabled(true);
        browser.getSettings().setDomStorageEnabled(true);
        browser.getSettings().setAllowFileAccess(false);
        browser.getSettings().setAllowContentAccess(true);
        browser.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, android.webkit.WebResourceRequest request) {
                return !VIEWER_URL.equals(request.getUrl().toString());
            }
        });
        browser.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                finishFileSelection(null);
                pendingFile = callback;
                Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/pdf");
                try {
                    startActivityForResult(picker, PICK_PDF);
                } catch (ActivityNotFoundException error) {
                    finishFileSelection(null);
                    Toast.makeText(ViewerActivity.this, "PDF를 선택할 파일 앱이 없습니다.", Toast.LENGTH_LONG).show();
                }
                return true;
            }
        });
        setContentView(browser);
        browser.loadUrl(VIEWER_URL);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent result) {
        super.onActivityResult(requestCode, resultCode, result);
        if (requestCode == PICK_PDF) {
            finishFileSelection(WebChromeClient.FileChooserParams.parseResult(resultCode, result));
        }
    }

    private void finishFileSelection(Uri[] files) {
        if (pendingFile != null) {
            pendingFile.onReceiveValue(files);
            pendingFile = null;
        }
    }
}
