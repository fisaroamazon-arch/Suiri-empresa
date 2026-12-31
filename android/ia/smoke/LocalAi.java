package br.com.suiri.empresa;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
public class LocalAi {
    private static native byte[] generateNative(String file,String projector,byte[] prompt,byte[] image,int threads,int tokens);
    private static native void resetNative();
    public static void main(String[] args){
        System.load(args[0]);resetNative();
        byte[] answer=generateNative(args[1],"","Responda apenas a cor do céu em um dia claro: azul.".getBytes(StandardCharsets.UTF_8),new byte[0],4,48);
        String text=new String(answer,StandardCharsets.UTF_8).trim();
        if(text.isEmpty()||!text.toLowerCase(Locale.ROOT).contains("azul"))throw new AssertionError("Resposta real incompatível: "+text);
        System.out.println("Inferência JNI real aprovada: "+text);
    }
}
