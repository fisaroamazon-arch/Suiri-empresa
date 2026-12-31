package br.com.suiri.empresa;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import org.json.JSONObject;
import java.util.*;
import java.util.concurrent.ConcurrentLinkedQueue;

/** Foreground-only voice turns; never records or persists audio. Native callbacks stay on UI thread. */
final class VoiceAssistant {
    static final int MIC_REQUEST = 583;
    private final Activity activity;
    private final ConcurrentLinkedQueue<String> events=new ConcurrentLinkedQueue<>();
    private SpeechRecognizer recognizer;
    private TextToSpeech tts;
    private volatile String phase="idle";
    private volatile boolean ready=false,closed=false;
    private boolean pendingPermission=false, networkAllowed=false;
    private int generation=0;
    private String utterance="";
    VoiceAssistant(Activity activity){this.activity=activity;}
    private void emit(String type,String value){
        try{events.add(new JSONObject().put("type",type).put("value",value).toString());while(events.size()>12)events.poll();}catch(Exception ignored){}
    }
    String take(){String e=events.poll();return e==null?"":e;}
    String status(){
        try{return new JSONObject().put("phase",phase).put("offlineRecognition",Build.VERSION.SDK_INT>=31&&SpeechRecognizer.isOnDeviceRecognitionAvailable(activity)).put("speechAvailable",SpeechRecognizer.isRecognitionAvailable(activity)).put("ttsReady",ready).toString();}
        catch(Exception e){return "{\"phase\":\"idle\"}";}
    }
    private void disposeRecognizer(){if(recognizer!=null){try{recognizer.cancel();recognizer.destroy();}catch(Exception ignored){}recognizer=null;}}
    private void fail(String message){++generation;disposeRecognizer();phase="idle";emit("error",message);}
    void listen(boolean allowNetwork){
        activity.runOnUiThread(()->{
            if(closed||!"idle".equals(phase))return;
            networkAllowed=allowNetwork;
            if(activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
                phase="permission";pendingPermission=true;
                activity.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},MIC_REQUEST);return;
            }
            startRecognition();
        });
    }
    void permissionResult(boolean allowed){
        if(!pendingPermission)return;pendingPermission=false;
        if(closed)return;
        phase="idle";
        if(allowed)startRecognition();else emit("error","Permissão de microfone não concedida.");
    }
    private void startRecognition(){
        final int ticket=++generation;
        disposeRecognizer();
        try{
            boolean offline=!networkAllowed&&Build.VERSION.SDK_INT>=31&&SpeechRecognizer.isOnDeviceRecognitionAvailable(activity);
            if(!offline&&!networkAllowed){fail("Reconhecimento offline indisponível. Configure a voz local do Android ou autorize o reconhecimento online nesta sessão.");return;}
            if(!offline&&!SpeechRecognizer.isRecognitionAvailable(activity)){fail("Nenhum serviço de reconhecimento de voz instalado.");return;}
            recognizer=offline?SpeechRecognizer.createOnDeviceSpeechRecognizer(activity):SpeechRecognizer.createSpeechRecognizer(activity);
            phase="listening";
            recognizer.setRecognitionListener(new RecognitionListener(){
                public void onReadyForSpeech(Bundle params){if(ticket==generation)emit("ready",offline?"offline":"online");}
                public void onBeginningOfSpeech(){}
                public void onRmsChanged(float rms){}
                public void onBufferReceived(byte[] buffer){}
                public void onEndOfSpeech(){if(ticket==generation)phase="recognizing";}
                public void onError(int code){if(ticket!=generation)return;
                    String message=code==SpeechRecognizer.ERROR_NO_MATCH||code==SpeechRecognizer.ERROR_SPEECH_TIMEOUT?"Não consegui ouvir. Toque no microfone para tentar novamente.":code==SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS?"Microfone sem permissão.":"Reconhecimento de voz indisponível (código "+code+"). Verifique o idioma português e o serviço de voz.";
                    fail(message);
                }
                public void onResults(Bundle data){if(ticket!=generation)return;ArrayList<String> values=data.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);String t=values==null||values.isEmpty()?"":values.get(0).trim();++generation;disposeRecognizer();phase="idle";if(t.isEmpty())emit("error","Nenhuma fala reconhecida.");else emit("transcript",t.substring(0,Math.min(3000,t.length())));}
                public void onPartialResults(Bundle data){}
                public void onEvent(int eventType,Bundle params){}
            });
            Intent intent=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE,"pt-BR");
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS,1);
            intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE,offline);
            recognizer.startListening(intent);
        }catch(Exception e){fail("Não foi possível iniciar o microfone: "+e.getClass().getSimpleName());}
    }
    void finishListening(){activity.runOnUiThread(()->{if(recognizer!=null&&"listening".equals(phase)){try{phase="recognizing";recognizer.stopListening();}catch(Exception e){fail("Não foi possível concluir a escuta.");}}});}
    void speak(String text){
        if(text==null||text.trim().isEmpty())return;
        final String safe=text.substring(0,Math.min(3500,text.length()));
        activity.runOnUiThread(()->{
            if(closed||!"idle".equals(phase))return;
            phase="preparing";final int ticket=++generation;
            if(tts!=null&&ready){speakNow(safe,ticket);return;}
            if(tts!=null){tts.shutdown();tts=null;}
            tts=new TextToSpeech(activity,status->activity.runOnUiThread(()->{
                if(closed||ticket!=generation)return;
                if(status!=TextToSpeech.SUCCESS){phase="idle";emit("error","Síntese de voz não disponível.");return;}
                ready=true;speakNow(safe,ticket);
            }));
        });
    }
    private void speakNow(String text,int ticket){
        try{
            if(ticket!=generation||closed)return;
            Set<Voice> all=tts.getVoices();Voice chosen=null;
            if(all!=null)for(Voice v:all){Locale l=v.getLocale();if(!v.isNetworkConnectionRequired()&&"pt".equals(l.getLanguage())&&"BR".equalsIgnoreCase(l.getCountry())&&!v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)){if(chosen==null||v.getQuality()>chosen.getQuality())chosen=v;}}
            if(chosen==null||tts.setVoice(chosen)!=TextToSpeech.SUCCESS){phase="idle";emit("error","Instale uma voz português do Brasil offline nas configurações de síntese de voz do Android.");return;}
            utterance="suiri-"+ticket;
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener(){
                public void onStart(String id){}
                public void onDone(String id){activity.runOnUiThread(()->{if(ticket==generation&&id.equals(utterance)){phase="idle";emit("spoken","");}});}
                public void onError(String id){activity.runOnUiThread(()->{if(ticket==generation){phase="idle";emit("error","Falha na leitura da resposta.");}});}
            });
            phase="speaking";
            if(tts.speak(text,TextToSpeech.QUEUE_FLUSH,null,utterance)!=TextToSpeech.SUCCESS){phase="idle";emit("error","Não foi possível reproduzir a resposta.");}
        }catch(Exception e){phase="idle";emit("error","Voz local indisponível.");}
    }
    void stop(){activity.runOnUiThread(()->{++generation;pendingPermission=false;disposeRecognizer();if(tts!=null)tts.stop();phase="idle";events.clear();});}
    void close(){activity.runOnUiThread(()->{closed=true;++generation;pendingPermission=false;disposeRecognizer();if(tts!=null){tts.stop();tts.shutdown();tts=null;}ready=false;phase="idle";events.clear();});}
}
