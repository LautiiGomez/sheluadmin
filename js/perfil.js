// Mi perfil: carga y guardado de nombre y color.
(function (global) {
  'use strict';

  var Panel = global.Panel = global.Panel || {};

  var PALETA = [
    { nombre: 'Azul', valor: '#2F6FED' },
    { nombre: 'Verde', valor: '#1F9D55' },
    { nombre: 'Turquesa', valor: '#0E9AA7' },
    { nombre: 'Violeta', valor: '#7C4DFF' },
    { nombre: 'Rosa', valor: '#D6409F' },
    { nombre: 'Naranja', valor: '#D97706' },
    { nombre: 'Rojo', valor: '#D64545' },
    { nombre: 'Grafito', valor: '#5B6470' }
  ];

  var formulario;
  var nombreInput;
  var colores;
  var mensaje;
  var correo;
  var boton;
  var chatInput;
  var activoInput;
  var cliente;
  var usuarioId;
  var coloresOcupados = {};
  var iniciado = false;

  function mostrar(texto, tipo) {
    mensaje.textContent = texto;
    mensaje.className = 'mensaje' + (tipo ? ' mensaje--' + tipo : '');
    mensaje.hidden = false;
  }

  function limpiarMensaje() {
    mensaje.textContent = '';
    mensaje.hidden = true;
  }

  function actualizarNombreEnBarra(nombre) {
    var usuario = document.getElementById('usuario');
    if (usuario) {
      usuario.textContent = nombre;
    }
  }

  function pintarPaleta(seleccionado) {
    colores.innerHTML = '';

    PALETA.forEach(function (item) {
      var ocupadoPor = coloresOcupados[item.valor];
      var id = 'color-' + item.nombre.toLowerCase();

      var etiqueta = document.createElement('label');
      etiqueta.className = 'paleta__opcion' + (ocupadoPor ? ' paleta__opcion--ocupada' : '');
      if (ocupadoPor) {
        etiqueta.title = item.nombre + ': en uso por ' + ocupadoPor;
      }

      var input = document.createElement('input');
      input.type = 'radio';
      input.name = 'color';
      input.value = item.valor;
      input.id = id;
      input.setAttribute('aria-label', item.nombre);
      if (ocupadoPor) {
        input.disabled = true;
      }
      if (item.valor === seleccionado) {
        input.checked = true;
      }

      var marca = document.createElement('span');
      marca.className = 'paleta__color';
      marca.style.backgroundColor = item.valor;
      marca.setAttribute('aria-hidden', 'true');

      etiqueta.appendChild(input);
      etiqueta.appendChild(marca);
      colores.appendChild(etiqueta);
    });
  }

  async function cargarPerfil() {
    try {
      var resultados = await Promise.all([
        cliente.from('perfiles').select('id, nombre, color'),
        cliente.from('avisos_config')
          .select('telegram_chat_id, activo')
          .eq('usuario_id', usuarioId)
          .maybeSingle()
      ]);

      var perfilResultado = resultados[0];
      var avisosResultado = resultados[1];

      if (perfilResultado.error) {
        pintarPaleta(null);
        mostrar('No se pudo cargar el perfil: ' + perfilResultado.error.message, 'error');
        return;
      }

      var filas = perfilResultado.data || [];
      var propio = null;
      coloresOcupados = {};

      filas.forEach(function (fila) {
        if (fila.id === usuarioId) {
          propio = fila;
        } else if (fila.color) {
          coloresOcupados[fila.color] = fila.nombre;
        }
      });

      if (propio) {
        nombreInput.value = propio.nombre;
        actualizarNombreEnBarra(propio.nombre);
      }

      pintarPaleta(propio ? propio.color : null);

      if (avisosResultado.error) {
        mostrar('No se pudieron cargar los avisos: ' + avisosResultado.error.message, 'error');
        return;
      }

      var avisos = avisosResultado.data || null;
      chatInput.value = avisos && avisos.telegram_chat_id
        ? avisos.telegram_chat_id
        : '';
      activoInput.checked = !!(avisos && avisos.activo);
    } catch (error) {
      pintarPaleta(null);
      mostrar('No se pudo cargar el perfil. Revisá la conexión.', 'error');
    }
  }

  async function guardar(evento) {
    evento.preventDefault();
    limpiarMensaje();

    var nombre = nombreInput.value.trim();
    var elegido = formulario.querySelector('input[name="color"]:checked');
    var chat = chatInput.value.trim();
    var activo = activoInput.checked;

    if (!nombre) {
      mostrar('Escribí tu nombre.', 'error');
      nombreInput.focus();
      return;
    }
    if (!elegido) {
      mostrar('Elegí un color.', 'error');
      return;
    }
    if (activo && !chat) {
      mostrar('Para recibir avisos, cargá tu chat id de Telegram.', 'error');
      chatInput.focus();
      return;
    }
    if (chat && !/^-?\d+$/.test(chat)) {
      mostrar('El chat id debe ser un número (puede empezar con -).', 'error');
      chatInput.focus();
      return;
    }

    boton.disabled = true;
    try {
      var resultado = await cliente.from('perfiles').upsert({
        id: usuarioId,
        nombre: nombre,
        color: elegido.value
      }, { onConflict: 'id' });

      if (resultado.error) {
        if (resultado.error.code === '23505') {
          mostrar('Ese color ya está en uso. Elegí otro.', 'error');
        } else {
          mostrar('No se pudo guardar el perfil: ' + resultado.error.message, 'error');
        }
        return;
      }

      var avisos = await cliente.from('avisos_config').upsert({
        usuario_id: usuarioId,
        telegram_chat_id: chat || null,
        activo: activo
      }, { onConflict: 'usuario_id' });

      if (avisos.error) {
        mostrar('Perfil guardado, pero no se pudieron guardar los avisos: ' +
          avisos.error.message, 'error');
        return;
      }

      actualizarNombreEnBarra(nombre);
      mostrar('Perfil guardado.', 'ok');
      await cargarPerfil();
    } catch (error) {
      mostrar('No se pudo guardar el perfil. Revisá la conexión.', 'error');
    } finally {
      boton.disabled = false;
    }
  }

  function iniciar(sesion) {
    if (iniciado) {
      return;
    }

    cliente = Panel.auth.cliente;
    usuarioId = sesion.user.id;
    formulario = document.getElementById('formulario-perfil');
    if (!formulario) {
      return;
    }

    nombreInput = document.getElementById('perfil-nombre');
    colores = document.getElementById('perfil-colores');
    mensaje = document.getElementById('perfil-mensaje');
    correo = document.getElementById('perfil-correo');
    boton = formulario.querySelector('button[type="submit"]');
    chatInput = document.getElementById('perfil-telegram');
    activoInput = document.getElementById('perfil-avisos-activo');

    if (!chatInput || !activoInput) {
      return;
    }

    correo.textContent = (sesion.user && sesion.user.email) || '';
    formulario.addEventListener('submit', guardar);
    iniciado = true;

    cargarPerfil();
  }

  Panel.perfil = { iniciar: iniciar };
})(window);
