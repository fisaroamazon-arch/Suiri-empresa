package br.com.suiri.empresa;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.net.URLConnection;
import java.util.*;

public final class DemoActivity extends Activity {
    private static final String ORIGIN="https://demo.invalid";
    private WebView page;
    private GeolocationPermissions.Callback pedido;
    private boolean precisa(){
        return checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION)
            ==android.content.pm.PackageManager.PERMISSION_GRANTED;
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
        super.onRequestPermissionsResult(code,permissions,results);
        if(code==805 && pedido!=null){
            GeolocationPermissions.Callback resposta=pedido;
            pedido=null;
            resposta.invoke(ORIGIN,precisa(),false);
        }
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout box=new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        if (android.os.Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            box.setOnApplyWindowInsetsListener((view,insets)->{
                android.graphics.Insets area=insets.getInsets(android.view.WindowInsets.Type.systemBars()
                    | android.view.WindowInsets.Type.displayCutout() | android.view.WindowInsets.Type.ime());
                view.setPadding(area.left,area.top,area.right,area.bottom);
                return insets;
            });
        } else box.setFitsSystemWindows(true);
        box.setBackgroundColor(0xff064f43);
        LinearLayout bar=new LinearLayout(this);
        TextView label=new TextView(this);
        label.setText("  DEMO  •  Dados fictícios");
        label.setTextColor(0xffffffff);
        label.setTextSize(13);
        bar.addView(label,new LinearLayout.LayoutParams(0,-2,1));
        Button trocar=new Button(this), sair=new Button(this);
        boolean inicialEquipe=getIntent().getBooleanExtra("equipe",false);
        trocar.setText(inicialEquipe?"Gestão":"Equipe");
        sair.setText("Sair");
        for(Button b:new Button[]{trocar,sair}){
            b.setAllCaps(false);
            b.setTextSize(13);
            int minimo=(int)Math.ceil(48*getResources().getDisplayMetrics().density);
            b.setMinWidth(minimo);
            b.setMinHeight(minimo);
            bar.addView(b);
        }
        sair.setOnClickListener(v->finish());
        trocar.setOnClickListener(v->new android.app.AlertDialog.Builder(this)
            .setTitle("Trocar perfil sem senha")
            .setMessage("Você vai abrir o perfil de " + ("Equipe".contentEquals(trocar.getText()) ? "funcionário" : "administrador")
                + " na mesma empresa fictícia deste aparelho.")
            .setNegativeButton("Cancelar",null).setPositiveButton("Trocar",(d,i)->{
                boolean equipe="Equipe".contentEquals(trocar.getText());
                trocar.setText(equipe?"Gestão":"Equipe");
                page.loadUrl(ORIGIN+"/index.html"+(equipe?"?equipe":""));
            }).show());
        box.addView(bar);
        page=new WebView(this);
        box.addView(page,new LinearLayout.LayoutParams(-1,0,1));
        box.addView(new Atalhos(this,page));
        setContentView(box);
        if(android.os.Build.VERSION.SDK_INT>=33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::onBackPressed);
        WebSettings s=page.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(true);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        page.setWebChromeClient(new WebChromeClient(){
            @Override public void onGeolocationPermissionsShowPrompt(String origin,GeolocationPermissions.Callback callback){
                if(!ORIGIN.equals(origin) || pedido!=null){callback.invoke(origin,false,false);return;}
                if(precisa()){callback.invoke(origin,true,false);return;}
                pedido=callback;
                requestPermissions(new String[]{android.Manifest.permission.ACCESS_COARSE_LOCATION,
                    android.Manifest.permission.ACCESS_FINE_LOCATION},805);
            }
            @Override public void onGeolocationPermissionsHidePrompt(){pedido=null;}
        });
        page.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest request){
                if((ORIGIN+"/sair").equals(request.getUrl().toString()))finish();
                else if(request.isForMainFrame() && (ORIGIN+"/trocar-perfil-demo").equals(request.getUrl().toString()))
                    trocar.performClick();
                return true;
            }
            public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest request){
                Uri u=request.getUrl();
                String path=u.getPath();
                if("https".equals(u.getScheme()) && "demo.invalid".equals(u.getAuthority())
                    && "GET".equals(request.getMethod()) && path!=null && path.matches("/[a-zA-Z0-9_./-]+")
                    && !path.contains("..") && !path.contains("//")){
                    try {
                        String type=URLConnection.guessContentTypeFromName(path);
                        if(path.endsWith(".js"))type="application/javascript";
                        if(path.endsWith(".css"))type="text/css";
                        if(path.endsWith(".wasm"))type="application/wasm";
                        if(path.endsWith(".html"))type="text/html";
                        Map<String,String> headers=new HashMap<>();
                        headers.put("Cache-Control","no-store");
                        headers.put("Content-Security-Policy","default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob:; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; worker-src 'none'");
                        return new WebResourceResponse(type==null?"application/octet-stream":type,
                            type!=null && (type.startsWith("text/")||type.endsWith("javascript"))?"UTF-8":null,
                            200,"OK",headers,getAssets().open("demo"+path));
                    } catch(IOException ignored){}
                }
                return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",new HashMap<>(),null);
            }
        });
        page.loadUrl(ORIGIN+"/index.html"+(inicialEquipe?"?equipe":""));
    }
    @Override public void onBackPressed(){
        page.evaluateJavascript("window.suiriTratarVoltarAndroid?.() === true",handled->{
            if(!"true".equals(handled)) finish();
        });
    }
    @Override public void onDestroy(){
        if(page!=null){page.stopLoading();page.destroy();}
        super.onDestroy();
    }
}
