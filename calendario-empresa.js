(() => {
    'use strict';
    // Datas civis ficam em AAAA-MM-DD. Eventos continuam sendo instantes UTC.
    const zone=()=>window.suiriGlobal?.regiaoAtual?.fuso;
    const cache=new Map();
    function civil(value, fuso=zone()){
        if(!cache.has(fuso))cache.set(fuso,new Intl.DateTimeFormat('en-CA',{
            timeZone:fuso,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',
            minute:'2-digit',second:'2-digit',hourCycle:'h23'
        }));
        const p=Object.fromEntries(cache.get(fuso).formatToParts(new Date(value)).map(v=>[v.type,v.value]));
        return p.year+'-'+p.month+'-'+p.day+' '+p.hour+':'+p.minute+':'+p.second;
    }
    function somar(iso,dias){
        const d=new Date(iso+'T00:00:00Z');
        d.setUTCDate(d.getUTCDate()+dias);
        return d.toISOString().slice(0,10);
    }
    function limite(iso,hora='00:00',fim=false){
        const horario=iso+'T'+hora+(fim?':59.999':':00.000');
        const fuso=zone();
        if(!fuso)return new Date(horario);
        const wall=Date.parse(horario+'Z');
        const local=ms=>Date.parse(civil(ms,fuso).replace(' ','T')+'Z')+new Date(ms).getUTCMilliseconds();
        // Os deslocamentos antes e depois da transição cobrem as duas ocorrências de uma hora repetida.
        const start=wall-36*3600000,end=wall+36*3600000;
        const candidates=[...new Set([start,end].map(i=>wall-(local(i)-i)))].sort((a,b)=>a-b);
        const exact=candidates.filter(i=>local(i)===wall);
        if(exact.length)return new Date(fim?exact.at(-1):exact[0]);
        // Hora inexistente na mudança de horário. Limitar a janela à borda do salto.
        let lo=start,hi=end;
        while(hi-lo>1){
            const mid=Math.floor((lo+hi)/2);
            if(local(mid)>=wall)hi=mid;else lo=mid;
        }
        return new Date(fim?lo:hi);
    }
    window.suiriCalendario={civil,somar,limite};
})();
