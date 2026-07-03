const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' })); 

const pool = new Pool({
    connectionString: process.env.DATABASE_URL || 'postgresql://postgres:33226568@localhost:5432/servihogar',
    ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
});

async function inicializarBaseDeDatos() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS usuarios (
                id_usuario SERIAL PRIMARY KEY, nombre VARCHAR(100), correo VARCHAR(100) UNIQUE, contrasena VARCHAR(100), rol VARCHAR(20)
            );
        `);
        
        const columnasExtras = [
            'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS sexo VARCHAR(20);',
            'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS servicios TEXT;',
            'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS tarifa DECIMAL(10,2);',
            'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS disponible BOOLEAN DEFAULT FALSE;',
            'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS estado VARCHAR(50);',
            'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS zona VARCHAR(100);',
            'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS latitud DECIMAL(10,6);',
            'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS longitud DECIMAL(10,6);',
            'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS foto_perfil TEXT;'
        ];
        for (let query of columnasExtras) {
            try { await pool.query(query); } catch (e) {} 
        }

        await pool.query(`
            CREATE TABLE IF NOT EXISTS mensajes (
                id_mensaje SERIAL PRIMARY KEY,
                remitente_id INTEGER REFERENCES usuarios(id_usuario) ON DELETE CASCADE,
                destinatario_id INTEGER REFERENCES usuarios(id_usuario) ON DELETE CASCADE,
                texto TEXT NOT NULL, fecha TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS notificaciones (
                id_notificacion SERIAL PRIMARY KEY,
                usuario_id INTEGER REFERENCES usuarios(id_usuario) ON DELETE CASCADE,
                remitente_id INTEGER REFERENCES usuarios(id_usuario) ON DELETE CASCADE,
                titulo VARCHAR(100), mensaje TEXT, tipo VARCHAR(50), latitud DECIMAL(10,6), longitud DECIMAL(10,6), fecha TIMESTAMP DEFAULT CURRENT_TIMESTAMP, leida BOOLEAN DEFAULT FALSE
            );
        `);
        console.log('✅ Base de datos conectada. Rastreo de errores activado.');
    } catch (err) { console.error('❌ Error fatal en DB:', err.message); }
}
inicializarBaseDeDatos();

// RUTAS DE AUTENTICACIÓN
app.post('/api/registro', async (req, res) => {
    const { nombre, correo, contrasena, rol } = req.body;
    try {
        const nuevo = await pool.query('INSERT INTO usuarios (nombre, correo, contrasena, rol) VALUES ($1, $2, $3, $4) RETURNING id_usuario, nombre, correo, rol', [nombre, correo, contrasena, rol]);
        res.json({ success: true, usuario: nuevo.rows[0] });
    } catch (err) { console.error('Error Registro:', err.message); res.status(500).json({ success: false, message: 'El correo ya existe' }); }
});

app.post('/api/login', async (req, res) => {
    const { correo, contrasena } = req.body;
    try {
        const result = await pool.query('SELECT * FROM usuarios WHERE correo = $1 AND contrasena = $2', [correo, contrasena]);
        if (result.rows.length > 0) res.json({ success: true, usuario: result.rows[0] });
        else res.status(401).json({ success: false, message: 'Credenciales incorrectas' });
    } catch (err) { console.error('Error Login:', err.message); res.status(500).json({ success: false }); }
});

// RUTAS PERFIL Y BÚSQUEDA
app.put('/api/trabajador/:id', async (req, res) => {
    try {
        const { sexo, servicios, tarifa, disponible, estado, zona, latitud, longitud, foto_perfil } = req.body;
        await pool.query(
            `UPDATE usuarios SET sexo=$1, servicios=$2, tarifa=$3, disponible=$4, estado=$5, zona=$6, latitud=$7, longitud=$8, foto_perfil=$9 WHERE id_usuario=$10`,
            [sexo, servicios, tarifa, disponible, estado, zona, latitud, longitud, foto_perfil, req.params.id]
        );
        res.json({ success: true });
    } catch (err) { console.error('Error Perfil:', err.message); res.status(500).json({ success: false }); }
});

app.get('/api/trabajadores', async (req, res) => {
    try {
        const { estado, zona } = req.query; // Capturamos lo que el cliente selecciona
        
        let query = "SELECT id_usuario, nombre, sexo, servicios, tarifa, estado, zona, foto_perfil, latitud, longitud FROM usuarios WHERE rol = 'trabajador'";
        const params = [];
        let paramIndex = 1;

        // Si el cliente seleccionó un Estado, lo forzamos en la búsqueda SQL
        if (estado && estado !== "") {
            query += ` AND estado = $${paramIndex}`;
            params.push(estado);
            paramIndex++;
        }
        
        // Si el cliente seleccionó un Municipio/Sector, lo forzamos en la búsqueda SQL
        if (zona && zona !== "") {
            query += ` AND zona = $${paramIndex}`;
            params.push(zona);
        }

        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (err) { 
        console.error('Error Búsqueda:', err.message); 
        res.status(500).json({ success: false }); 
    }
});

// RUTAS DE CHAT 
app.post('/api/mensajes', async (req, res) => {
    try {
        const { remitente_id, destinatario_id, texto } = req.body;
        if(!remitente_id || !destinatario_id) throw new Error("IDs inválidos: " + remitente_id + " - " + destinatario_id);
        
        await pool.query('INSERT INTO mensajes (remitente_id, destinatario_id, texto) VALUES ($1, $2, $3)', [remitente_id, destinatario_id, texto]);
        res.json({ success: true });
    } catch (err) { console.error('Error enviando mensaje:', err.message); res.status(500).json({ success: false }); }
});

app.get('/api/mensajes/:id1/:id2', async (req, res) => {
    try {
        const { id1, id2 } = req.params;
        if(id1 === 'undefined' || id2 === 'undefined') return res.json([]); // Prevenir error 500

        const result = await pool.query(`SELECT * FROM mensajes WHERE (remitente_id = $1 AND destinatario_id = $2) OR (remitente_id = $2 AND destinatario_id = $1) ORDER BY fecha ASC`, [id1, id2]);
        res.json(result.rows);
    } catch (err) { console.error('Error leyendo chat:', err.message); res.status(500).json({ success: false }); }
});

app.get('/api/conversaciones/:id_trabajador', async (req, res) => {
    try {
        const result = await pool.query(`SELECT DISTINCT u.id_usuario, u.nombre, u.foto_perfil FROM usuarios u JOIN mensajes m ON u.id_usuario = m.remitente_id OR u.id_usuario = m.destinatario_id WHERE (m.destinatario_id = $1 OR m.remitente_id = $1) AND u.id_usuario != $1`, [req.params.id_trabajador]);
        res.json(result.rows);
    } catch (err) { console.error('Error leyendo conversaciones:', err.message); res.status(500).json({ success: false }); }
});

// RUTAS NOTIFICACIONES Y PAGO
app.post('/api/notificaciones', async (req, res) => {
    try {
        const { usuario_id, remitente_id, titulo, mensaje, tipo, latitud, longitud } = req.body;
        await pool.query('INSERT INTO notificaciones (usuario_id, remitente_id, titulo, mensaje, tipo, latitud, longitud) VALUES ($1, $2, $3, $4, $5, $6, $7)', [usuario_id, remitente_id, titulo, mensaje, tipo, latitud, longitud]);
        res.json({ success: true });
    } catch (err) { console.error('Error notificando:', err.message); res.status(500).json({ success: false }); }
});

app.get('/api/notificaciones/:id_usuario', async (req, res) => {
    try {
        const result = await pool.query(`SELECT * FROM notificaciones WHERE usuario_id = $1 AND leida = FALSE ORDER BY fecha DESC`, [req.params.id_usuario]);
        res.json(result.rows);
    } catch (err) { console.error('Error buscando notif:', err.message); res.status(500).json({ success: false }); }
});

app.put('/api/notificaciones/:id_notificacion/leer', async (req, res) => {
    try {
        await pool.query('UPDATE notificaciones SET leida = TRUE WHERE id_notificacion = $1', [req.params.id_notificacion]);
        res.json({ success: true });
    } catch (err) { console.error('Error leyendo notif:', err.message); res.status(500).json({ success: false }); }
});

app.post('/api/pago', (req, res) => {
    const { monto_usuario } = req.body;
    const monto = parseFloat(monto_usuario);
    res.json({ success: true, monto_trabajador: monto.toFixed(2), comision: (monto * 0.15).toFixed(2), total_cliente: (monto * 1.15).toFixed(2) });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🚀 SERVIDOR SERVIHOGAR PRO ENCENDIDO EN PUERTO ${PORT}`));