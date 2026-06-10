let currentGeoJSON = null;
let currentFileName = "";

// Tambahan variabel untuk mencegah ghost timer dan set cooldown
let adTimerInterval = null;
let lastAdShownTime = 0;
const AD_COOLDOWN_MS = 3 * 60 * 1000; // 3 menit cooldown

// ─── AD MODAL SYSTEM ─────────────────────────────────────────────────────────
// showAdThenRun(callback) — tampilkan iklan popup 5 detik, lalu jalankan callback download
function showAdThenRun(downloadCallback) {
    const now = Date.now();

    // Cek apakah masih dalam masa cooldown
    if (now - lastAdShownTime < AD_COOLDOWN_MS) {
        downloadCallback(); // Langsung download tanpa pop-up
        return;
    }

    const overlay  = document.getElementById('ad-modal-overlay');
    const skipBtn  = document.getElementById('ad-modal-skip-btn');
    const countEl  = document.getElementById('ad-countdown-num');
    const countTxt = document.getElementById('ad-countdown-text');
    const dlBtn    = document.getElementById('ad-download-btn');

    // Reset state
    skipBtn.classList.add('hidden');
    dlBtn.classList.add('hidden');
    countTxt.classList.remove('hidden');
    countEl.textContent = '5';
    overlay.classList.remove('hidden');

    // 1. Kunci Scroll Body
    document.body.style.overflow = 'hidden';

    // 2. Cegah Bypass Focus (Tab) & Escape
    const trapFocus = (e) => {
        if (e.key === 'Tab' || e.key === 'Escape') {
            e.preventDefault();
        }
    };
    document.addEventListener('keydown', trapFocus);

    // 3. Anti-Bypass DOM (MutationObserver)
    // Mencegah user menghapus elemen modal atau mengganti style via Inspect Element (DevTools)
    const antiTamperObserver = new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
            // Kasus A: Jika elemen dihapus dari DOM secara paksa
            if (mutation.removedNodes) {
                mutation.removedNodes.forEach((node) => {
                    if (node.id === 'ad-modal-overlay' || node.id === 'ad-modal') {
                        cleanupAdSystem();
                        Toast.show("Tindakan tidak valid terdeteksi. Download dibatalkan.", "error");
                    }
                });
            }
            // Kasus B & C: Manipulasi atribut 'class' (hidden) atau 'style' (display: none)
            if (mutation.type === 'attributes') {
                if (mutation.attributeName === 'class' && overlay.classList.contains('hidden') && adTimerInterval) {
                    overlay.classList.remove('hidden'); // Paksa muncul kembali
                }
                if (mutation.attributeName === 'style' && overlay.style.display === 'none') {
                    overlay.style.display = 'flex'; // Paksa muncul kembali
                }
            }
        });
    });

    // FIX BUG 4: Pantau HANYA elemen overlay dan modalnya saja, BUKAN document.body
    const adModal = document.getElementById('ad-modal');
    antiTamperObserver.observe(overlay, { attributes: true, childList: true });
    antiTamperObserver.observe(adModal, { childList: true, subtree: true });

    // Bersihkan interval sebelumnya jika ada (Mencegah Ghost Timer)
    if (adTimerInterval) clearInterval(adTimerInterval);

    let seconds = 5;
    adTimerInterval = setInterval(() => {
        seconds--;
        countEl.textContent = seconds;
        if (seconds <= 0) {
            clearInterval(adTimerInterval);
            countTxt.classList.add('hidden');
            skipBtn.classList.remove('hidden');
            dlBtn.classList.remove('hidden');
        }
    }, 1000);

    // Fungsi Helper untuk membersihkan event & observer saat selesai
    function cleanupAdSystem() {
        if (adTimerInterval) clearInterval(adTimerInterval);
        document.body.style.overflow = ''; // Kembalikan scroll
        document.removeEventListener('keydown', trapFocus);
        antiTamperObserver.disconnect();
    }

    // Tombol Download Sekarang / Lewati
    function doDownload() {
        cleanupAdSystem();
        
        overlay.classList.add('hidden');
        skipBtn.onclick = null;
        dlBtn.onclick = null;
        
        lastAdShownTime = Date.now(); // Catat waktu iklan ditutup untuk cooldown
        downloadCallback();
    }

    skipBtn.onclick = doDownload;
    dlBtn.onclick   = doDownload;
}

// ─── INIT ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    setupDropzone('dz-format', 'file-format', handleSpatialFile);

    document.getElementById('btn-export-geojson').addEventListener('click', () => {
        if(!currentGeoJSON) return Toast.show("Tidak ada data untuk diekspor.", "error");
        if(typeof JSZip === 'undefined') return Toast.show("Pustaka JSZip gagal dimuat.", "error");
        showAdThenRun(() => {
            downloadFile(JSON.stringify(currentGeoJSON), `${currentFileName}.geojson`, "application/geo+json");
        });
    });

    document.getElementById('btn-export-shp').addEventListener('click', () => {
        if(!currentGeoJSON) return Toast.show("Tidak ada data untuk diekspor.", "error");
        showAdThenRun(() => {
            window.showLoading("Membangun paket Shapefile...");
            setTimeout(async () => {
                try {
                    await exportShapefile(currentGeoJSON, currentFileName || 'export_spasial');
                    Toast.show("Shapefile berhasil diunduh.", "success");
                } catch (error) {
                    console.error("SHP Export Error: ", error);
                    Toast.show("Gagal memproses: " + error.message, "error");
                } finally {
                    window.hideLoading();
                }
            }, 100);
        });
    });

    document.getElementById('btn-export-kml').addEventListener('click', () => {
        if(!currentGeoJSON) return Toast.show("Tidak ada data untuk diekspor.", "error");
        if(typeof tokml === 'undefined') return Toast.show("Pustaka tokml gagal dimuat.", "error");
        showAdThenRun(() => {
            const kmlString = tokml(currentGeoJSON);
            downloadFile(kmlString, `${currentFileName}.kml`, "application/vnd.google-earth.kml+xml");
        });
    });
});

// ─── SHP WRITER ──────────────────────────────────────────────────────────────

function flattenCoords(coords) {
    if (Array.isArray(coords) && coords.length > 0 && typeof coords[0] === 'number') {
        return [coords[0], coords[1]];
    }
    if (Array.isArray(coords)) return coords.map(flattenCoords);
    return coords;
}

function prepareFeatures(geojson) {
    return geojson.features
        .filter(f => f.geometry && f.geometry.type && f.geometry.coordinates)
        .map((f, i) => {
            const feat = JSON.parse(JSON.stringify(f));
            feat.geometry.coordinates = flattenCoords(feat.geometry.coordinates);
            if (!feat.properties || Object.keys(feat.properties).length === 0) {
                feat.properties = { id: i + 1 };
            } else {
                for (let key in feat.properties) {
                    if (feat.properties[key] !== null && typeof feat.properties[key] === 'object') {
                        feat.properties[key] = JSON.stringify(feat.properties[key]);
                    }
                }
            }
            return feat;
        });
}

function groupByType(features) {
    const groups = { Point: [], LineString: [], Polygon: [] };
    features.forEach(f => {
        const t = f.geometry.type;
        if (t === 'Point' || t === 'MultiPoint') groups.Point.push(f);
        else if (t === 'LineString' || t === 'MultiLineString') groups.LineString.push(f);
        else if (t === 'Polygon' || t === 'MultiPolygon') groups.Polygon.push(f);
    });
    return groups;
}

function writeInt32BE(view, offset, value) { view.setInt32(offset, value, false); }
function writeInt32LE(view, offset, value) { view.setInt32(offset, value, true); }
function writeDouble(view, offset, value)  { view.setFloat64(offset, value, true); }

function getBBox(features) {
    let minX=Infinity, minY=Infinity, maxX=-Infinity, maxY=-Infinity;
    function scan(coords) {
        if (typeof coords[0] === 'number') {
            if(coords[0]<minX) minX=coords[0]; if(coords[0]>maxX) maxX=coords[0];
            if(coords[1]<minY) minY=coords[1]; if(coords[1]>maxY) maxY=coords[1];
        } else coords.forEach(scan);
    }
    features.forEach(f => scan(f.geometry.coordinates));
    return { minX, minY, maxX, maxY };
}

function writeSHPFileHeader(view, shapeType, fileLength, bbox) {
    writeInt32BE(view, 0, 9994);
    for (let i=1;i<=5;i++) writeInt32BE(view, i*4, 0);
    writeInt32BE(view, 24, fileLength/2);
    writeInt32LE(view, 28, 1000);
    writeInt32LE(view, 32, shapeType);
    writeDouble(view, 36, bbox.minX); writeDouble(view, 44, bbox.minY);
    writeDouble(view, 52, bbox.maxX); writeDouble(view, 60, bbox.maxY);
    writeDouble(view, 68, 0); writeDouble(view, 76, 0);
    writeDouble(view, 84, 0); writeDouble(view, 92, 0);
}

function buildPointSHP(features) {
    const recContentBytes = 4+8+8;
    const totalBytes = 100 + features.length*(8+recContentBytes);
    const buf = new ArrayBuffer(totalBytes);
    const view = new DataView(buf);
    writeSHPFileHeader(view, 1, totalBytes, getBBox(features));
    let offset = 100;
    features.forEach((f, i) => {
        const coords = f.geometry.type==='Point' ? f.geometry.coordinates : f.geometry.coordinates[0];
        writeInt32BE(view, offset, i+1);
        writeInt32BE(view, offset+4, recContentBytes/2);
        writeInt32LE(view, offset+8, 1);
        writeDouble(view, offset+12, coords[0]);
        writeDouble(view, offset+20, coords[1]);
        offset += 8+recContentBytes;
    });
    return buf;
}

function flatRings(feature) {
    if (feature.geometry.type==='Polygon') return feature.geometry.coordinates;
    return feature.geometry.coordinates.reduce((a,p)=>a.concat(p),[]);
}
function flatParts(feature) {
    if (feature.geometry.type==='LineString') return [feature.geometry.coordinates];
    return feature.geometry.coordinates;
}

function buildPolygonSHP(features) {
    const recBuffers = features.map((f,i) => {
        const rings=flatRings(f), numParts=rings.length;
        const numPoints=rings.reduce((s,r)=>s+r.length,0);
        const cb=4+32+4+4+numParts*4+numPoints*16;
        const buf=new ArrayBuffer(8+cb); const view=new DataView(buf);
        writeInt32BE(view,0,i+1); writeInt32BE(view,4,cb/2);
        let o=8; writeInt32LE(view,o,5); o+=4;
        let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
        rings.forEach(r=>r.forEach(([x,y])=>{if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;}));
        writeDouble(view,o,minX);o+=8; writeDouble(view,o,minY);o+=8;
        writeDouble(view,o,maxX);o+=8; writeDouble(view,o,maxY);o+=8;
        writeInt32LE(view,o,numParts);o+=4; writeInt32LE(view,o,numPoints);o+=4;
        let ps=0; rings.forEach(r=>{writeInt32LE(view,o,ps);o+=4;ps+=r.length;});
        rings.forEach(r=>r.forEach(([x,y])=>{writeDouble(view,o,x);o+=8;writeDouble(view,o,y);o+=8;}));
        return buf;
    });
    return combineSHPRecords(recBuffers,5,features);
}

function buildLineSHP(features) {
    const recBuffers = features.map((f,i) => {
        const parts=flatParts(f), numParts=parts.length;
        const numPoints=parts.reduce((s,p)=>s+p.length,0);
        const cb=4+32+4+4+numParts*4+numPoints*16;
        const buf=new ArrayBuffer(8+cb); const view=new DataView(buf);
        writeInt32BE(view,0,i+1); writeInt32BE(view,4,cb/2);
        let o=8; writeInt32LE(view,o,3); o+=4;
        let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
        parts.forEach(p=>p.forEach(([x,y])=>{if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;}));
        writeDouble(view,o,minX);o+=8; writeDouble(view,o,minY);o+=8;
        writeDouble(view,o,maxX);o+=8; writeDouble(view,o,maxY);o+=8;
        writeInt32LE(view,o,numParts);o+=4; writeInt32LE(view,o,numPoints);o+=4;
        let ps=0; parts.forEach(p=>{writeInt32LE(view,o,ps);o+=4;ps+=p.length;});
        parts.forEach(p=>p.forEach(([x,y])=>{writeDouble(view,o,x);o+=8;writeDouble(view,o,y);o+=8;}));
        return buf;
    });
    return combineSHPRecords(recBuffers,3,features);
}

function combineSHPRecords(recBuffers, shapeType, features) {
    const totalBytes = 100+recBuffers.reduce((s,b)=>s+b.byteLength,0);
    const out = new Uint8Array(totalBytes);
    let offset=0;
    recBuffers.forEach(b=>{out.set(new Uint8Array(b),100+offset);offset+=b.byteLength;});
    const view=new DataView(out.buffer);
    writeSHPFileHeader(view, shapeType, totalBytes, getBBox(features));
    return out.buffer;
}

function buildSHXFromSHP(shpBuf, shapeType, features) {
    const shpView=new DataView(shpBuf);
    const records=[];
    let offset=100;
    while(offset<shpBuf.byteLength) {
        const cl=shpView.getInt32(offset+4,false)*2;
        records.push({offset:offset/2,contentLen:cl/2});
        offset+=8+cl;
    }
    const shxSize=100+records.length*8;
    const buf=new ArrayBuffer(shxSize); const view=new DataView(buf);
    writeSHPFileHeader(view, shapeType, shxSize, getBBox(features));
    records.forEach((r,i)=>{
        writeInt32BE(view,100+i*8,r.offset);
        writeInt32BE(view,100+i*8+4,r.contentLen);
    });
    return buf;
}

function buildDBF(features) {
    if(features.length===0) return new ArrayBuffer(0);
    const props=features[0].properties||{};
    const fields=Object.keys(props).slice(0,10).map(name=>({name:name.substring(0,10).toUpperCase(),key:name,len:254}));
    const headerSize=32+fields.length*32+1;
    const recordSize=1+fields.reduce((s,f)=>s+f.len,0);
    const totalSize=headerSize+features.length*recordSize;
    const buf=new ArrayBuffer(totalSize); const view=new DataView(buf); const bytes=new Uint8Array(buf);
    view.setUint8(0,3);
    const now=new Date();
    view.setUint8(1,now.getFullYear()-1900); view.setUint8(2,now.getMonth()+1); view.setUint8(3,now.getDate());
    writeInt32LE(view,4,features.length);
    view.setUint16(8,headerSize,true); view.setUint16(10,recordSize,true);
    const enc=new TextEncoder();
    fields.forEach((field,i)=>{
        const offset=32+i*32;
        bytes.set(enc.encode(field.name).slice(0,10),offset);
        view.setUint8(offset+11,67); view.setUint8(offset+16,field.len);
    });
    bytes[32+fields.length*32]=0x0D;
    features.forEach((f,ri)=>{
        let offset=headerSize+ri*recordSize;
        bytes[offset]=0x20; offset++;
        fields.forEach(field=>{
            let val=(f.properties[field.key]!==null&&f.properties[field.key]!==undefined)?String(f.properties[field.key]):'';
            bytes.set(enc.encode(val.substring(0,field.len)),offset);
            offset+=field.len;
        });
    });
    return buf;
}

const WGS84_PRJ=`GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]`;

async function exportShapefile(geojson, baseName) {
    const features=prepareFeatures(geojson);
    if(features.length===0) throw new Error("Tidak ada geometri spasial di dalam file ini.");
    const groups=groupByType(features);
    const zip=new JSZip();
    const typeMap=[
        {key:'Point',     label:'points',   buildSHP:buildPointSHP,   shapeType:1},
        {key:'Polygon',   label:'polygons',  buildSHP:buildPolygonSHP, shapeType:5},
        {key:'LineString',label:'lines',     buildSHP:buildLineSHP,    shapeType:3},
    ];
    let hasData=false;
    typeMap.forEach(({key,label,buildSHP,shapeType})=>{
        const feats=groups[key];
        if(feats.length===0) return;
        hasData=true;
        const shpBuf=buildSHP(feats);
        const shxBuf=buildSHXFromSHP(shpBuf,shapeType,feats);
        const dbfBuf=buildDBF(feats);
        const folder=zip.folder(label);
        folder.file(`${label}.shp`,shpBuf);
        folder.file(`${label}.shx`,shxBuf);
        folder.file(`${label}.dbf`,dbfBuf);
        folder.file(`${label}.prj`,WGS84_PRJ);
    });
    if(!hasData) throw new Error("Tidak ada geometri yang valid untuk diekspor.");
    const content=await zip.generateAsync({type:'blob'});
    const a=document.createElement('a');
    a.href=URL.createObjectURL(content);
    a.download=`${baseName}.zip`;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ─── FILE HANDLERS ───────────────────────────────────────────────────────────

function handleSpatialFile(file) {
    const ext=file.name.split('.').pop().toLowerCase();
    const baseName=file.name.substring(0,file.name.lastIndexOf('.'));
    if(!['kml','gpx'].includes(ext)) return Toast.show("Format tidak valid. Unggah .kml atau .gpx","error");
    window.showLoading("Membaca data spasial...");
    setTimeout(()=>{
        const reader=new FileReader();
        reader.onload=(e)=>{
            try {
                const xmlData=new DOMParser().parseFromString(e.target.result,"text/xml");
                if(ext==='kml') currentGeoJSON=toGeoJSON.kml(xmlData);
                else if(ext==='gpx') currentGeoJSON=toGeoJSON.gpx(xmlData);
                if(currentGeoJSON&&currentGeoJSON.features.length>0) {
                    currentFileName=baseName;
                    document.getElementById('format-actions').classList.remove('hidden');
                    document.getElementById('format-filename').innerHTML=`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg> Berhasil memuat ${currentGeoJSON.features.length} fitur.`;
                    Toast.show("Berkas berhasil dibaca.","success");
                } else {
                    Toast.show("Geometri valid tidak ditemukan.","error");
                }
            } catch(error) {
                Toast.show("Gagal mengurai data XML.","error");
                console.error(error);
            } finally {
                window.hideLoading();
            }
        };
        reader.readAsText(file);
    },100);
}

function downloadFile(content, fileName, contentType) {
    const a = document.createElement("a");
    const file = new Blob([content], { type: contentType });
    a.href = URL.createObjectURL(file);
    a.download = fileName; 
    a.click();
    
    // Tambahkan delay 1 detik sebelum mencabut URL dari memori
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    
    Toast.show(`Berkas ${fileName} diunduh.`, "success");
}