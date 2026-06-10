document.addEventListener('DOMContentLoaded', () => {
    setupDropzone('dz-coordinate', 'file-coordinate', handleTabularData);
});

function getUtmProjString(zoneStr) {
    const zoneNum = zoneStr.match(/\d+/)[0];
    const isSouth = zoneStr.toUpperCase().includes('S');
    return `+proj=utm +zone=${zoneNum} ${isSouth ? '+south ' : ''}+datum=WGS84 +units=m +no_defs`;
}

function handleTabularData(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    if (!['csv', 'xlsx'].includes(ext)) {
        return Toast.show("Silakan unggah berkas .csv atau .xlsx", "error");
    }

    window.showLoading("Menganalisis koordinat...");

    setTimeout(() => {
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const data = new Uint8Array(e.target.result);
                const workbook = XLSX.read(data, { type: 'array' });
                const firstSheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[firstSheetName];
                
                let rows = XLSX.utils.sheet_to_json(worksheet);
                if(rows.length === 0) {
                    window.hideLoading();
                    return Toast.show("Tabel data kosong.", "error");
                }

                const mode = document.getElementById('coord-mode').value;
                let zone = document.getElementById('utm-zone').value;
                const keys = Object.keys(rows[0]);
                
                // Deteksi header kolom yang lebih robust
                const latKey = keys.find(k => k.trim().toLowerCase().includes('lat') || k.trim().toLowerCase() === 'y' || k.trim().toLowerCase().includes('lintang'));
                const lonKey = keys.find(k => k.trim().toLowerCase().includes('lon') || k.trim().toLowerCase().includes('lng') || k.trim().toLowerCase() === 'x' || k.trim().toLowerCase().includes('bujur'));
                const eastingKey = keys.find(k => k.trim().toLowerCase().includes('east') || k.trim().toLowerCase() === 'x');
                const northingKey = keys.find(k => k.trim().toLowerCase().includes('north') || k.trim().toLowerCase() === 'y');

                if (mode === 'wgs2utm' && latKey && lonKey) {
                    const sampleRow = rows.find(r => !isNaN(parseFloat(r[lonKey])) && !isNaN(parseFloat(r[latKey])));
                    if (sampleRow) {
                        const sampleLon = parseFloat(sampleRow[lonKey]);
                        const sampleLat = parseFloat(sampleRow[latKey]);
                        
                        // Validasi Rentang WGS84
                        if (sampleLon >= -180 && sampleLon <= 180 && sampleLat >= -90 && sampleLat <= 90) {
                            const detectedZoneNum = Math.floor((sampleLon + 180) / 6) + 1;
                            const detectedHemisphere = sampleLat >= 0 ? 'N' : 'S';
                            const detectedZoneStr = `${detectedZoneNum}${detectedHemisphere}`;
                            
                            const zoneDropdown = document.getElementById('utm-zone');
                            if([...zoneDropdown.options].some(opt => opt.value === detectedZoneStr)) {
                                zoneDropdown.value = detectedZoneStr;
                                zone = detectedZoneStr; 
                                Toast.show(`Auto-Detect: Zona UTM ${detectedZoneStr}`, "success");
                            }
                        }
                    }
                }

                if (mode === 'wgs2utm' && (!latKey || !lonKey)) {
                    window.hideLoading();
                    return Toast.show("Gagal mendeteksi kolom Lintang/Bujur.", "error");
                }
                if (mode === 'utm2wgs' && (!eastingKey || !northingKey)) {
                    window.hideLoading();
                    return Toast.show("Gagal mendeteksi kolom Easting/Northing.", "error");
                }

                const wgs84 = "WGS84";
                const utm = getUtmProjString(zone);

                const newRows = rows.map(row => {
                    let coords;
                    if (mode === 'wgs2utm') {
                        const lon = parseFloat(row[lonKey]);
                        const lat = parseFloat(row[latKey]);
                        if(isNaN(lon) || isNaN(lat)) return row; 
                        
                        coords = proj4(wgs84, utm, [lon, lat]); 
                        return { ...row, UTM_Easting: coords[0].toFixed(3), UTM_Northing: coords[1].toFixed(3), UTM_Zone: zone };
                    } else {
                        const e = parseFloat(row[eastingKey]);
                        const n = parseFloat(row[northingKey]);
                        if(isNaN(e) || isNaN(n)) return row;
                        
                        coords = proj4(utm, wgs84, [e, n]); 
                        return { ...row, WGS84_Longitude: coords[0].toFixed(7), WGS84_Latitude: coords[1].toFixed(7) };
                    }
                });

                const newWs = XLSX.utils.json_to_sheet(newRows);
                const newWb = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(newWb, newWs, "Converted");
                
                const outFileName = `Converted_${file.name.split('.')[0]}.csv`; 
                
                // Bungkus ekspor dengan Ad Modal
                if (typeof showAdThenRun === 'function') {
                    window.hideLoading(); // Sembunyikan loading sebelum pop-up muncul
                    showAdThenRun(() => {
                        XLSX.writeFile(newWb, outFileName, { bookType: 'csv' });
                        Toast.show(`Berhasil mengonversi ${newRows.length} koordinat.`, "success");
                    });
                } else {
                    window.hideLoading(); // Sembunyikan loading jika tidak ada fungsi iklan
                    XLSX.writeFile(newWb, outFileName, { bookType: 'csv' });
                    Toast.show(`Berhasil mengonversi ${newRows.length} koordinat.`, "success");
                }

            } catch (error) {
                console.error(error);
                window.hideLoading(); // Pastikan loading hilang jika terjadi error
                Toast.show("Gagal memproses tabel. Pastikan struktur data valid.", "error");
            } 
            
            // CATATAN: Blok finally { window.hideLoading(); } sudah dihapus total dari sini
        };
        reader.readAsArrayBuffer(file);
    }, 100);
}