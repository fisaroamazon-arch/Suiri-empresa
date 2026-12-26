package br.com.suiri.empresa;

import android.app.Activity;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.LinearLayout;

/** A barra solicita navegação. Cada tela mantém suas próprias validações. */
public final class Atalhos extends LinearLayout {
    private final Button[] botoes = new Button[3];
    public Atalhos(Activity activity, WebView web) {
        super(activity);
        setOrientation(HORIZONTAL);
        setVisibility(GONE);
        String[] textos = {"Missões","Ponto","Avisos"};
        int dp48 = (int)Math.ceil(48 * getResources().getDisplayMetrics().density);
        for (int i=0; i<textos.length; i++) {
            final int indice=i;
            Button b=new Button(activity, null, android.R.attr.borderlessButtonStyle);
            b.setText(textos[i]);
            b.setTextSize(14);
            b.setAllCaps(false);
            b.setMinWidth(dp48);
            b.setMinHeight(dp48);
            b.setPadding(0,0,0,0);
            b.setOnClickListener(v->web.evaluateJavascript("window.suiriRotas?.abrir("+indice+")",null));
            botoes[i]=b;
            addView(b,new LayoutParams(0,LayoutParams.WRAP_CONTENT,1));
        }
        web.addJavascriptInterface(this,"SuiriAtalhos");
    }

    @JavascriptInterface public void atualizar(int ativa, boolean ponto, boolean escuro) {
        post(()->{
            setVisibility(ativa>=0 && ativa<=3 ? VISIBLE : GONE);
            botoes[1].setVisibility(ponto ? VISIBLE : GONE);
            setBackgroundColor(escuro ? 0xff132923 : 0xffedf6f1);
            for(int i=0;i<botoes.length;i++){
                Button b=botoes[i];
                b.setSelected(i==ativa);
                b.setTextColor(escuro ? (i==ativa ? 0xff89f4c5 : 0xffe4ecea) :
                    (i==ativa ? 0xff006442 : 0xff354641));
                b.setTypeface(null,i==ativa ? android.graphics.Typeface.BOLD : android.graphics.Typeface.NORMAL);
            }
        });
    }
}
