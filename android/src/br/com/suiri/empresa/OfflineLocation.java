package br.com.suiri.empresa;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import org.json.JSONObject;
import java.util.function.Consumer;

/** One explicit point action only; never tracks the worker in the background. */
final class OfflineLocation {
    static Runnable capture(Activity activity,String regra,long click,Consumer<JSONObject> callback){
        JSONObject missing=new JSONObject();
        try{missing.put("regra",regra).put("indisponivel",true);}catch(Exception ignored){}
        LocationManager manager=(LocationManager)activity.getSystemService(Context.LOCATION_SERVICE);
        if(manager==null||activity.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED){
            callback.accept(missing);return ()->{};
        }
        Handler handler=new Handler(Looper.getMainLooper());
        final class Reading implements LocationListener {
            boolean done=false;
            final Runnable timeout=()->finish(missing);
            void cancel(){
                done=true;handler.removeCallbacks(timeout);
                try{manager.removeUpdates(this);}catch(Exception ignored){}
            }
            void finish(JSONObject result){
                if(done)return;cancel();callback.accept(result);
            }
            boolean use(Location loc){
                if(loc==null||!LocationManager.GPS_PROVIDER.equals(loc.getProvider())||!loc.hasAccuracy())return false;
                long measured=loc.getElapsedRealtimeNanos()/1000000L;
                long age=Math.abs(measured-click),now=SystemClock.elapsedRealtime();
                if(measured<=0||measured>now||age>30000||now-measured>30000)return false;
                if(!Double.isFinite(loc.getLatitude())||!Double.isFinite(loc.getLongitude())||!Float.isFinite(loc.getAccuracy())||loc.getAccuracy()<=0)return false;
                boolean simulated=Build.VERSION.SDK_INT>=31?loc.isMock():loc.isFromMockProvider();
                try{
                    JSONObject gps=new JSONObject().put("regra",regra).put("latitude",loc.getLatitude())
                        .put("longitude",loc.getLongitude()).put("precisao",loc.getAccuracy()).put("idade_ms",age)
                        .put("simulado",simulated).put("provedor","gps");
                    finish(gps);return true;
                }catch(Exception ignored){return false;}
            }
            @Override public void onLocationChanged(Location loc){use(loc);}
            @Override public void onProviderDisabled(String provider){finish(missing);}
            @Override public void onProviderEnabled(String provider){}
            @Override public void onStatusChanged(String provider,int status,Bundle extras){}
        }
        Reading reading=new Reading();
        try{
            if(!manager.isProviderEnabled(LocationManager.GPS_PROVIDER)){reading.finish(missing);return ()->{};}
            if(reading.use(manager.getLastKnownLocation(LocationManager.GPS_PROVIDER)))return ()->{};
            handler.postDelayed(reading.timeout,15000L);
            manager.requestLocationUpdates(LocationManager.GPS_PROVIDER,0L,0f,reading,Looper.getMainLooper());
        }catch(Exception error){reading.finish(missing);}
        return reading::cancel;
    }
    private OfflineLocation(){}
}
