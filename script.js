
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getFirestore, collection, addDoc, onSnapshot, query, orderBy, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";


const firebaseConfig = {
  apiKey: "AIzaSyDlxVQmOFkC1RyUDmJZ8dNSfLmWHwj1FlI",
  authDomain: "servihogar-fb788.firebaseapp.com",
  projectId: "servihogar-fb788",
  storageBucket: "servihogar-fb788.firebasestorage.app",
  messagingSenderId: "442659640477",
  appId: "1:442659640477:web:bd49ac6481b84b9b69f074",
  measurementId: "G-JFDVQ8HVFT"
};


const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

console.log("¡Conexión exitosa a la base de datos de ServiHogar!");


let usuarioActual = null;
let usuarioDestinoChat = null; 
let intervaloChat = null; 
let intervaloNotificaciones = null;
let mapaTrabajador = null;
let controlRuta = null; 
let fotoPerfilBase64 = null; 

const zonasPorEstado = {
    "Zulia": ["Maracaibo", "San Francisco", "Cabimas", "Ciudad Ojeda"],
    "Miranda": ["Petare", "Chacao", "Baruta", "Los Teques"],
    "Carabobo": ["Valencia", "San Diego", "Naguanagua", "Puerto Cabello"],
    "Distrito Capital": ["El Recreo", "Sucre", "Catedral", "La Candelaria"]
};


function mostrarNotificacion(mensaje, tipo = 'info') {
    const contenedor = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast toast-${tipo}`;
    let icono = tipo === 'exito' ? 'fa-circle-check' : (tipo === 'error' ? 'fa-circle-xmark' : 'fa-circle-info');
    toast.innerHTML = `<i class="fa-solid ${icono}"></i> <span>${mensaje}</span>`;
    
    contenedor.appendChild(toast);
    setTimeout(() => toast.style.opacity = '1', 10);
    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}


function cambiarPantalla(idPantalla) {
    document.querySelectorAll('.pantalla-pantalla').forEach(p => p.classList.remove('activa'));
    document.getElementById(idPantalla).classList.add('activa');
}

function configurarInterfazUsuario() {
    if (!usuarioActual) {
        cambiarPantalla('pantalla-inicio');
        return;
    }

    // Pedir ubicación real al navegador usando GPS / WiFi
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition((pos) => {
            usuarioActual.latitud = pos.coords.latitude;
            usuarioActual.longitud = pos.coords.longitude;
            
            // Si el mapa ya cargó (trabajador), lo centramos a la posición real
            if (mapaTrabajador) {
                mapaTrabajador.setView([usuarioActual.latitud, usuarioActual.longitud], 13);
            }
        }, (err) => {
            console.warn("GPS denegado o no disponible. Usando ubicación por defecto.");
        }, { enableHighAccuracy: true }); // Fuerza mayor precisión satelital
    }

    if (usuarioActual.rol === 'cliente') {
        cambiarPantalla('pantalla-cliente');
        document.getElementById('nombre-cliente-nav').textContent = usuarioActual.nombre;
        cargarTrabajadores(); 
        
    } else if (usuarioActual.rol === 'trabajador') {
        cambiarPantalla('pantalla-trabajador');
        document.getElementById('nombre-trabajador-nav').textContent = usuarioActual.nombre;
        if(usuarioActual.foto_perfil) document.getElementById('foto-perfil-nav').src = usuarioActual.foto_perfil;

        inicializarMapa();
        cargarConversacionesTrabajador();
        iniciarMotorNotificaciones(); 
        
        if (!usuarioActual.zona || !usuarioActual.tarifa) {
            prepararFormularioPerfil();
            abrirModal('modal-perfil-trabajador');
        }
    }
}

document.querySelectorAll('.btn-logout').forEach(btn => {
    btn.addEventListener('click', () => {
        usuarioActual = null;
        if(intervaloChat) clearInterval(intervaloChat);
        if(intervaloNotificaciones) clearInterval(intervaloNotificaciones);
        cambiarPantalla('pantalla-inicio');
        mostrarNotificacion('Sesión cerrada', 'info');
    });
});


function abrirModal(id) { document.getElementById(id).style.display = 'flex'; }
function cerrarModal(id) { 
    document.getElementById(id).style.display = 'none'; 
    if(id === 'modal-chat-sistema' && intervaloChat) clearInterval(intervaloChat);
}

document.getElementById('btn-nav-registro').onclick = () => abrirModal('modal-registro');
document.getElementById('btn-nav-login').onclick = () => abrirModal('modal-login');
document.getElementById('btn-abrir-mi-perfil-lateral')?.addEventListener('click', () => {
    prepararFormularioPerfil();
    abrirModal('modal-perfil-trabajador');
});

// Autenticación (se mantiene igual, conectando al backend)
document.getElementById('form-registro-sistema').addEventListener('submit', async (e) => {
    e.preventDefault();
    const datos = {
        nombre: document.getElementById('reg-nombre').value,
        correo: document.getElementById('reg-correo').value,
        contrasena: document.getElementById('reg-password').value,
        rol: document.getElementById('reg-rol').value
    };
    try {
        const res = await fetch('http://localhost:3000/api/registro', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos)
        });
        const data = await res.json();
        if (data.success) {
            mostrarNotificacion('¡Registro exitoso! Inicia sesión.', 'exito');
            cerrarModal('modal-registro'); e.target.reset(); abrirModal('modal-login');
        } else { mostrarNotificacion(data.message, 'error'); }
    } catch (error) { mostrarNotificacion('Error de conexión', 'error'); }
});

document.getElementById('form-login-sistema').addEventListener('submit', async (e) => {
    e.preventDefault();
    const datos = {
        correo: document.getElementById('login-correo').value,
        contrasena: document.getElementById('login-password').value
    };
    try {
        const res = await fetch('http://localhost:3000/api/login', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos)
        });
        const data = await res.json();
        if (data.success) {
            usuarioActual = data.usuario;
            cerrarModal('modal-login'); e.target.reset();
            mostrarNotificacion(`Bienvenido, ${usuarioActual.nombre}`, 'exito');
            configurarInterfazUsuario();
        } else { mostrarNotificacion(data.message, 'error'); }
    } catch (error) { mostrarNotificacion('Error de conexión', 'error'); }
});


function prepararFormularioPerfil() {
    const estadoSelect = document.getElementById('perf-estado');
    const zonaSelect = document.getElementById('perf-zona');
    
    // Forzar actualización de zonas al abrir
    const zonas = zonasPorEstado[estadoSelect.value] || [];
    zonaSelect.innerHTML = zonas.map(z => `<option value="${z}">${z}</option>`).join('');
}

document.getElementById('perf-estado')?.addEventListener('change', function(e) {
    const zonas = zonasPorEstado[e.target.value] || [];
    document.getElementById('perf-zona').innerHTML = zonas.map(z => `<option value="${z}">${z}</option>`).join('');
});

document.getElementById('input-foto-archivo')?.addEventListener('change', function(e) {
    const file = e.target.files[0];
    if (file) {
        document.getElementById('nombre-archivo-foto').textContent = file.name;
        const reader = new FileReader();
        reader.onload = (evento) => {
            fotoPerfilBase64 = evento.target.result;
            document.getElementById('img-perfil-preview').src = fotoPerfilBase64;
        };
        reader.readAsDataURL(file);
    }
});

document.getElementById('form-perfil-data')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const checkboxes = document.querySelectorAll('.chk-serv:checked');
    const servicios = Array.from(checkboxes).map(cb => cb.value).join(', ');

    const datosPerfil = {
        sexo: document.getElementById('perf-sexo').value,
        servicios: servicios,
        tarifa: document.getElementById('perf-tarifa').value,
        estado: document.getElementById('perf-estado').value,
        zona: document.getElementById('perf-zona').value,
        foto_perfil: fotoPerfilBase64 || usuarioActual.foto_perfil,
        disponible: true, latitud: usuarioActual.latitud, longitud: usuarioActual.longitud
    };

    try {
        const res = await fetch(`http://localhost:3000/api/trabajador/${usuarioActual.id_usuario}`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datosPerfil)
        });
        if ((await res.json()).success) {
            mostrarNotificacion('Perfil guardado exitosamente', 'exito');
            cerrarModal('modal-perfil-trabajador');
            usuarioActual = { ...usuarioActual, ...datosPerfil };
            if(usuarioActual.foto_perfil) document.getElementById('foto-perfil-nav').src = usuarioActual.foto_perfil;
            document.getElementById('txt-estado-disponibilidad').textContent = "En Línea";
            document.getElementById('txt-estado-disponibilidad').style.color = "var(--color-exito)";
            document.getElementById('chk-disponibilidad-trabajador').checked = true;
        }
    } catch (error) { mostrarNotificacion('Error guardando perfil', 'error'); }
});


document.getElementById('filtro-estado-cliente')?.addEventListener('change', function(e) {
    const zonas = zonasPorEstado[e.target.value] || [];
    document.getElementById('filtro-zona-cliente').innerHTML = '<option value="">Todas las zonas</option>' + 
        zonas.map(z => `<option value="${z}">${z}</option>`).join('');
});

document.getElementById('btn-ejecutar-busqueda')?.addEventListener('click', cargarTrabajadores);

async function cargarTrabajadores() {
    const estado = document.getElementById('filtro-estado-cliente').value;
    const zona = document.getElementById('filtro-zona-cliente').value;
    const contenedor = document.getElementById('grid-preply-trabajadores');
    
    contenedor.innerHTML = '<div style="padding: 20px;"><i class="fa-solid fa-spinner fa-spin"></i> Buscando profesionales...</div>';

    try {
        const res = await fetch(`http://localhost:3000/api/trabajadores?estado=${estado}&zona=${zona}`);
        const trabajadores = await res.json();
        contenedor.innerHTML = '';
        
        if (trabajadores.length === 0) return contenedor.innerHTML = '<p>No hay profesionales disponibles.</p>';

        trabajadores.forEach(t => {
            const foto = t.foto_perfil || 'https://cdn-icons-png.flaticon.com/512/149/149071.png';
            const tags = (t.servicios ? t.servicios.split(',') : ['General']).map(s => `<span class="etiqueta-servicio">${s.trim()}</span>`).join('');
            
            const card = document.createElement('div');
            card.className = 'tarjeta-pro';
            card.innerHTML = `
                <img src="${foto}" class="tarjeta-foto">
                <div class="tarjeta-info">
                    <h4>${t.nombre} <span class="txt-pequeno">(${t.sexo || 'N/A'})</span></h4>
                    <p class="ubicacion"><i class="fa-solid fa-location-dot"></i> ${t.zona || 'N/A'}, ${t.estado || 'N/A'}</p>
                    <div class="servicios-tags-contenedor">${tags}</div>
                </div>
                <div class="tarjeta-accion">
                    <div class="precio-hora">$${t.tarifa || '0.00'}/h</div>
                    <button class="btn-principal" onclick="abrirChat(${t.id_usuario}, '${t.nombre}')">Escribir</button>
                </div>
            `;
            contenedor.appendChild(card);
        });
    } catch (error) { contenedor.innerHTML = '<p>Error conectando al servidor.</p>'; }
}

// ==========================================
// 7. SISTEMA DE CHAT CORREGIDO Y UBICACIÓN
// ==========================================
// Variable para controlar la escucha del chat en vivo en Firebase
let escuchaChatNube = null; 

function abrirChat(idDestino, nombreDestino) {
    usuarioDestinoChat = { id: idDestino, nombre: nombreDestino };
    document.getElementById('chat-nombre-corresponsal').textContent = nombreDestino;
    abrirModal('modal-chat-sistema');
    
    document.getElementById('bloque-acciones-pago-cliente').style.display = (usuarioActual.rol === 'cliente') ? 'block' : 'none';

    // Iniciamos la escucha en la nube
    cargarMensajesFirebase();
}

function cargarMensajesFirebase() {
    if (!usuarioActual || !usuarioDestinoChat) return;

    const contenedor = document.getElementById('cuerpo-mensajes-historial');
    contenedor.innerHTML = '<div class="mensaje-sistema">Conectando a la nube...</div>';

    // 1. Buscamos la caja de "mensajes" en Firestore y los ordenamos por hora
    const q = query(collection(db, "mensajes"), orderBy("timestamp", "asc"));

    // 2. onSnapshot es un radar: escucha CADA VEZ que alguien envía un mensaje nuevo
    if (escuchaChatNube) escuchaChatNube(); 
    
    escuchaChatNube = onSnapshot(q, (snapshot) => {
        contenedor.innerHTML = '';
        let hayMensajes = false;

        snapshot.forEach((doc) => {
            const m = doc.data();
            
            // Filtramos para ver solo la conversación entre tú y este contacto
            if ((m.remitente_id === usuarioActual.id_usuario && m.destinatario_id === usuarioDestinoChat.id) ||
                (m.remitente_id === usuarioDestinoChat.id && m.destinatario_id === usuarioActual.id_usuario)) {
                
                hayMensajes = true;
                const esMio = m.remitente_id === usuarioActual.id_usuario;
                const div = document.createElement('div');
                div.className = `burbuja-chat ${esMio ? 'mia' : 'ajena'}`;
                div.textContent = m.texto;
                contenedor.appendChild(div);
            }
        });

        if (!hayMensajes) {
            contenedor.innerHTML = '<div class="mensaje-sistema">Envía el primer mensaje a la nube.</div>';
        }
        
        contenedor.scrollTop = contenedor.scrollHeight; // Baja el scroll automático
    });
}

document.getElementById('btn-enviar-mensaje-chat')?.addEventListener('click', async () => {
    const input = document.getElementById('input-texto-mensaje');
    const texto = input.value.trim();
    if (!texto || !usuarioDestinoChat) return;

    try {
        // Guardamos el mensaje directamente en la base de datos de Google
        await addDoc(collection(db, "mensajes"), {
            remitente_id: usuarioActual.id_usuario,
            destinatario_id: usuarioDestinoChat.id,
            texto: texto,
            timestamp: serverTimestamp() // Google pone la hora exacta automáticamente
        });
        
        input.value = ''; 
    } catch (e) { 
        console.error(e);
    }
});

// NUEVO: Compartir Ubicación (Conectado a Google)
document.getElementById('btn-compartir-ubicacion')?.addEventListener('click', async () => {
    if (!usuarioActual || !usuarioDestinoChat) return;
    
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(async (pos) => {
            const lat = pos.coords.latitude;
            const lng = pos.coords.longitude;
            await enviarMensajeSistema(`📍 He compartido mi ubicación: Lat ${lat.toFixed(4)}, Lng ${lng.toFixed(4)}`);
        }, async (error) => {
            await enviarMensajeSistema(`📍 He compartido mi ubicación: Lat ${usuarioActual.latitud}, Lng ${usuarioActual.longitud}`);
        });
    }
});

async function enviarMensajeSistema(texto) {
    await addDoc(collection(db, "mensajes"), {
        remitente_id: usuarioActual.id_usuario,
        destinatario_id: usuarioDestinoChat.id,
        texto: texto,
        timestamp: serverTimestamp()
    });
}

async function cargarConversacionesTrabajador() {
    try {
        const res = await fetch(`http://localhost:3000/api/conversaciones/${usuarioActual.id_usuario}`);
        const clientes = await res.json();
        const contenedor = document.getElementById('lista-conversaciones-trabajador');
        contenedor.innerHTML = clientes.length === 0 ? '<p style="padding:10px; font-size:12px; color:#666;">No hay mensajes.</p>' : '';

        clientes.forEach(c => {
            const foto = c.foto_perfil || 'https://cdn-icons-png.flaticon.com/512/149/149071.png';
            const item = document.createElement('div');
            item.className = 'item-conversacion';
            item.innerHTML = `<img src="${foto}" class="avatar-micro"><span>${c.nombre}</span> <i class="fa-solid fa-chevron-right" style="margin-left:auto; color:#ccc;"></i>`;
            item.onclick = () => abrirChat(c.id_usuario, c.nombre);
            contenedor.appendChild(item);
        });
    } catch (e) {}
}

// ==========================================
// 8. PAGO, NOTIFICACIONES Y RUTAS EN MAPA
// ==========================================
document.getElementById('btn-solicitar-contratacion-flotante')?.addEventListener('click', () => abrirModal('modal-pago-simulador'));

document.getElementById('pago-monto-base')?.addEventListener('input', async (e) => {
    const monto = e.target.value;
    const btn = document.getElementById('btn-ejecutar-pago-final');
    if (monto > 0) {
        const data = await (await fetch('http://localhost:3000/api/pago', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ monto_usuario: monto })
        })).json();
        document.getElementById('calc-monto-trabajador').textContent = `$${data.monto_trabajador}`;
        document.getElementById('calc-monto-comision').textContent = `$${data.comision}`;
        document.getElementById('calc-monto-total').textContent = `$${data.total_cliente}`;
        btn.disabled = false;
    } else {
        btn.disabled = true;
    }
});

// Cuando el cliente paga: Crea notificación para el trabajador
document.getElementById('btn-ejecutar-pago-final')?.addEventListener('click', async () => {
    cerrarModal('modal-pago-simulador');
    mostrarNotificacion('¡Pago aprobado! El profesional recibirá la notificación con tu ubicación.', 'exito');
    
    // Crear notificación en la base de datos
    await fetch('http://localhost:3000/api/notificaciones', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            usuario_id: usuarioDestinoChat.id, // El trabajador
            remitente_id: usuarioActual.id_usuario, // El cliente
            titulo: "¡Trabajo Designado!",
            mensaje: `${usuarioActual.nombre} ha contratado tus servicios.`,
            tipo: "trabajo",
            latitud: usuarioActual.latitud,
            longitud: usuarioActual.longitud
        })
    });
    
    enviarMensajeSistema("SISTEMA: ✅ Pago confirmado. He enviado mis coordenadas a tus notificaciones de trabajo.");
});

// Motor de notificaciones del trabajador
function iniciarMotorNotificaciones() {
    if(intervaloNotificaciones) clearInterval(intervaloNotificaciones);
    revisarNotificaciones();
    intervaloNotificaciones = setInterval(revisarNotificaciones, 3000);
}

async function revisarNotificaciones() {
    if (!usuarioActual || usuarioActual.rol !== 'trabajador') return;
    try {
        const res = await fetch(`http://localhost:3000/api/notificaciones/${usuarioActual.id_usuario}`);
        const notifs = await res.json();
        const contenedor = document.getElementById('panel-solicitudes-trabajador');
        
        contenedor.innerHTML = notifs.length === 0 ? '<p style="padding:10px; font-size:12px; color:#666;">Sin solicitudes pendientes.</p>' : '';
        
        notifs.forEach(n => {
            const item = document.createElement('div');
            item.className = 'item-conversacion';
            item.style.backgroundColor = '#e8f4fd';
            item.style.borderLeft = '4px solid var(--color-exito)';
            item.innerHTML = `
                <div style="flex:1;">
                    <strong style="color:var(--color-exito)">${n.titulo}</strong><br>
                    <span style="font-size:0.8rem">${n.mensaje}</span>
                </div>
                <button class="btn-exito btn-pequeno" onclick="trazarRutaMapa(${n.id_notificacion}, ${n.latitud}, ${n.longitud})">Ver Ruta</button>
            `;
            contenedor.appendChild(item);
        });
    } catch (e) {}
}

// ==========================================
// 9. MAPA Y LEAFLET ROUTING MACHINE
// ==========================================
function inicializarMapa() {
    if (mapaTrabajador) return;
    mapaTrabajador = L.map('mapa-cobertura-trabajador').setView([usuarioActual.latitud, usuarioActual.longitud], 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(mapaTrabajador);
    setTimeout(() => { mapaTrabajador.invalidateSize(); }, 500);

    L.marker([usuarioActual.latitud, usuarioActual.longitud]).addTo(mapaTrabajador)
        .bindPopup('<b>Tu ubicación</b>').openPopup();
}

async function trazarRutaMapa(idNotificacion, latDestino, lngDestino) {
    // 1. Marcar notificación como leída
    await fetch(`http://localhost:3000/api/notificaciones/${idNotificacion}/leer`, { method: 'PUT' });
    revisarNotificaciones(); // Refrescar lista

    // 2. Validar si la distancia es mínima (ej: Pruebas en el mismo equipo/casa)
    const origen = L.latLng(usuarioActual.latitud, usuarioActual.longitud);
    const destino = L.latLng(latDestino, lngDestino);
    const distanciaMetros = origen.distanceTo(destino);

    if (distanciaMetros < 50) {
        mostrarNotificacion('El cliente se encuentra en tu misma ubicación física. No se requiere ruta.', 'info');
        return; // Detiene la ejecución para no trazar ruta falsa
    }

    // 3. Limpiar ruta anterior si existe
    if (controlRuta) mapaTrabajador.removeControl(controlRuta);

    // 4. Crear nueva ruta real
    controlRuta = L.Routing.control({
        waypoints: [origen, destino],
        routeWhileDragging: false,
        addWaypoints: false,
        fitSelectedRoutes: true,
        lineOptions: { styles: [{ color: '#007bff', opacity: 0.8, weight: 6 }] },
        show: false 
    }).addTo(mapaTrabajador);

    document.getElementById('indicador-ruta-caja').style.display = 'flex';
    mostrarNotificacion('Calculando ruta hacia el domicilio...', 'info');
}

document.getElementById('btn-finalizar-servicio-ruta')?.addEventListener('click', () => {
    if (controlRuta) {
        mapaTrabajador.removeControl(controlRuta);
        controlRuta = null;
    }
    document.getElementById('indicador-ruta-caja').style.display = 'none';
    mostrarNotificacion('¡Trabajo finalizado con éxito!', 'exito');
    
    // Regresar la vista al centro original
    mapaTrabajador.setView([usuarioActual.latitud, usuarioActual.longitud], 13);
});


document.addEventListener('click', function(e) {
    if (e.target.classList.contains('oculto')) {
        e.target.style.display = 'none';
    } else if (e.target.classList.contains('lista-notificaciones-internas') && !e.target.classList.contains('oculto')) {
        e.target.style.display = 'flex';
    }
});

window.abrirModal = abrirModal;
window.cerrarModal = cerrarModal;
window.abrirChat = abrirChat;
window.trazarRutaMapa = trazarRutaMapa;
window.cambiarPantalla = cambiarPantalla;