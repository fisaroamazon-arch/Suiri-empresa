package br.com.suiri.empresa;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

public final class AtualizacaoProvider extends ContentProvider {
    static final String MIME = "application/vnd.android.package-archive";
    private static final String CAMINHO = "/Suiri-Empresa.apk";

    static Uri uri(Context context) {
        return new Uri.Builder().scheme("content").authority(context.getPackageName() + ".atualizacao").path(CAMINHO).build();
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return CAMINHO.equals(uri.getPath()) ? MIME : null; }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode) || !CAMINHO.equals(uri.getPath())) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(AtualizacaoSuiri.arquivo(getContext()), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] args, String order) {
        if (!CAMINHO.equals(uri.getPath())) return null;
        String[] colunas = projection == null ? new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE} : projection;
        Object[] valores = new Object[colunas.length];
        File arquivo = AtualizacaoSuiri.arquivo(getContext());
        for (int i = 0; i < colunas.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(colunas[i])) valores[i] = "Suiri-Empresa.apk";
            if (OpenableColumns.SIZE.equals(colunas[i])) valores[i] = arquivo.length();
        }
        MatrixCursor cursor = new MatrixCursor(colunas);
        if (arquivo.isFile()) cursor.addRow(valores);
        return cursor;
    }

    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] args) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String selection, String[] args) { throw new UnsupportedOperationException(); }
}
