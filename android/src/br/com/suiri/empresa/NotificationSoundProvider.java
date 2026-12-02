package br.com.suiri.empresa;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.net.Uri;
import java.io.FileNotFoundException;

public final class NotificationSoundProvider extends ContentProvider {
    private static final String SOUND_PATH = "/suiri_aviso.wav";

    static Uri soundUri(Context context) {
        return new Uri.Builder().scheme("content").authority(context.getPackageName() + ".alertas")
            .path(SOUND_PATH).build();
    }

    @Override public boolean onCreate() {
        return true;
    }

    @Override public String getType(Uri uri) {
        return SOUND_PATH.equals(uri.getPath()) ? "audio/wav" : null;
    }

    @Override public AssetFileDescriptor openAssetFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode) || !SOUND_PATH.equals(uri.getPath())) {
            throw new FileNotFoundException("Som indisponível.");
        }
        return getContext().getResources().openRawResourceFd(R.raw.suiri_aviso);
    }

    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] args, String order) {
        return null;
    }

    @Override public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException();
    }

    @Override public int update(Uri uri, ContentValues values, String selection, String[] args) {
        throw new UnsupportedOperationException();
    }

    @Override public int delete(Uri uri, String selection, String[] args) {
        throw new UnsupportedOperationException();
    }
}
