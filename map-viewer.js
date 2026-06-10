document.addEventListener('DOMContentLoaded', () => {
    const map = L.map('map-container').setView([-2.5489, 118.0149], 5);
    window.mapInstance = map; 

    L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; OpenStreetMap &copy; CARTO',
        subdomains: 'abcd',
        maxZoom: 20
    }).addTo(map);

    let currentLayer = null;
    const mapDiv = document.getElementById('map-container');
    const overlay = document.getElementById('map-drop-overlay');
    const btnClearMap = document.getElementById('btn-clear-map');

    mapDiv.addEventListener('dragover', (e) => {
        e.preventDefault();
        overlay.classList.remove('hidden');
    });

    // Perbaikan bug overlay menyangkut menggunakan contains()
    mapDiv.addEventListener('dragleave', (e) => {
        if (!mapDiv.contains(e.relatedTarget)) {
            overlay.classList.add('hidden');
        }
    });

    btnClearMap.addEventListener('click', () => {
        if (currentLayer) { 
            map.removeLayer(currentLayer); 
            currentLayer = null; 
        }
        document.getElementById('validation-results').classList.add('hidden');
        btnClearMap.classList.add('hidden');
        Toast.show("Peta telah dibersihkan.", "success");
    });

    mapDiv.addEventListener('drop', (e) => {
        e.preventDefault();
        overlay.classList.add('hidden');
        
        if (e.dataTransfer.files.length > 0) {
            const file = e.dataTransfer.files[0];
            if (file.name.endsWith('.geojson') || file.name.endsWith('.json')) {
                
                window.showLoading("Memvalidasi topologi data...");
                
                setTimeout(() => {
                    const reader = new FileReader();
                    reader.onload = (ev) => {
                        try {
                            let geojsonData = JSON.parse(ev.target.result);

                            // Normalisasi: tangani semua tipe GeoJSON yang valid
                            if (geojsonData.type === 'Feature') {
                                // Satu fitur tunggal → bungkus jadi FeatureCollection
                                geojsonData = { type: 'FeatureCollection', features: [geojsonData] };
                            } else if (geojsonData.type === 'GeometryCollection' || 
                                       ['Point','MultiPoint','LineString','MultiLineString','Polygon','MultiPolygon'].includes(geojsonData.type)) {
                                // Geometry langsung (tanpa properties) → bungkus jadi Feature dulu
                                geojsonData = { 
                                    type: 'FeatureCollection', 
                                    features: [{ type: 'Feature', geometry: geojsonData, properties: {} }] 
                                };
                            }

                            // Validasi akhir: pastikan sudah jadi FeatureCollection yang valid
                            if (geojsonData.type !== 'FeatureCollection' || !Array.isArray(geojsonData.features)) {
                                throw new Error("Format GeoJSON tidak dikenali. Pastikan file bertipe FeatureCollection, Feature, atau Geometry.");
                            }

                            if(currentLayer) map.removeLayer(currentLayer);

                            let totalFeatures = geojsonData.features.length;
                            let hasPolygons = false;
                            let totalAreaHa = 0;
                            let selfIntersections = 0;

                            geojsonData.features.forEach(feature => {
                                if (!feature.geometry) return; // skip fitur tanpa geometri
                                if(feature.geometry.type === 'Polygon' || feature.geometry.type === 'MultiPolygon') {
                                    hasPolygons = true;
                                    const areaSqMeters = turf.area(feature);
                                    totalAreaHa += (areaSqMeters / 10000); 
                                    
                                    const kinks = turf.kinks(feature);
                                    if (kinks.features.length > 0) {
                                        selfIntersections += kinks.features.length;
                                    }
                                }
                            });

                            const valBox = document.getElementById('validation-results');
                            valBox.classList.remove('hidden');
                            btnClearMap.classList.remove('hidden');
                            
                            let reportHTML = `<strong>Hasil Analisis Otomatis:</strong><br>&bull; Memuat ${totalFeatures} fitur geometri.<br>`;
                            if (hasPolygons) {
                                reportHTML += `&bull; Total Luas Area: <strong>${totalAreaHa.toFixed(2)} Hektar</strong>.<br>`;
                                if (selfIntersections > 0) {
                                    reportHTML += `&bull; <span style="color:var(--error)">Peringatan: Ditemukan ${selfIntersections} area tumpang tindih (Self-Intersection).</span>`;
                                    valBox.classList.add('error-found');
                                } else {
                                    reportHTML += `&bull; <span style="color:var(--success)">Validasi Lulus: Topologi bersih, tidak ada anomali.</span>`;
                                    valBox.classList.remove('error-found');
                                }
                            }
                            valBox.innerHTML = reportHTML;

                            currentLayer = L.geoJSON(geojsonData, {
                                // Ganti var(--accent-primary) dengan #2563EB
                                style: { color: '#2563EB', weight: 2, fillOpacity: 0.2 },
                                pointToLayer: (feature, latlng) => L.circleMarker(latlng, { 
                                    radius: 6, 
                                    fillColor: '#2563EB', // Ganti di sini juga
                                    color: '#fff', 
                                    weight: 1, 
                                    fillOpacity: 0.8 
                                }),
                                onEachFeature: (feature, layer) => {
                                    if(feature.properties && Object.keys(feature.properties).length > 0) {
                                        let popupContent = '<div style="max-height:150px; overflow-y:auto; font-size:12px;">';
                                        for(const key in feature.properties) {
                                            popupContent += `<strong>${key}:</strong> ${feature.properties[key]}<br>`;
                                        }
                                        popupContent += '</div>';
                                        layer.bindPopup(popupContent);
                                    }
                                }
                            }).addTo(map);

                            map.fitBounds(currentLayer.getBounds(), { padding: [50, 50] });
                            Toast.show("Visualisasi berhasil dirender.", "success");

                        } catch(err) {
                            console.error(err);
                            Toast.show("Gagal membaca struktur GeoJSON.", "error");
                        } finally {
                            window.hideLoading();
                        }
                    };
                    reader.readAsText(file);
                }, 100);
            } else {
                Toast.show("Harap unggah berkas .geojson", "error");
            }
        }
    });
});