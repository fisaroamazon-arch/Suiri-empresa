package br.com.suiri.empresa;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

public class LocalAi {
    private static native byte[] generateNative(String file,String projector,byte[] prompt,byte[] image,int threads,int tokens);
    private static native void resetNative();
    public static void main(String[] args){
        System.load(args[0]);
        String[][] samples={
            {"Qual é a capital do Brasil? Responda só com o nome da cidade.","brasília"},
            {"Quanto é 7 mais 5? Responda com um número.","12"},
            {"Extraia apenas o nome do produto: 3 pacotes de arroz por 18 reais.","arroz"},
            {"A reunião de João começa às 14h e termina às 16h. A que horas começa?","14"}
        };
        int correct=0;
        for(String[] sample:samples){
            resetNative();
            byte[] answer=generateNative(args[1],"",sample[0].getBytes(StandardCharsets.UTF_8),new byte[0],4,64);
            String text=new String(answer,StandardCharsets.UTF_8).trim();
            if(text.isEmpty())throw new AssertionError("Sem resposta do modelo");
            boolean match=text.toLowerCase(Locale.ROOT).contains(sample[1]);
            if(match)correct++;
            System.out.println("SUIRI-BENCH "+sample[0]+" => "+text.replace('\n',' ')+" / "+match);
        }
        System.out.println("SUIRI-BENCH correspondências simples: "+correct+"/"+samples.length);
    }
}
