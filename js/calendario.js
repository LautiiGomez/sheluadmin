// Calendario semanal: crear, editar, mover, acortar y eliminar tareas.
(function (global) {
  'use strict';

  var Panel = global.Panel = global.Panel || {};

  var SOCIOS = (global.PanelConfig && global.PanelConfig.socios) || { a: '', b: '' };
  var COLOR_SIN_PERFIL = '#5b6470';
  var AREA_INICIAL = 'prospección';

  var cliente = null;
  var usuarioId = null;
  var calendario = null;
  var iniciado = false;

  var perfiles = [];
  var perfilesPorId = {};
  var tareas = [];
  var visibles = {};
  var tareaEditando = null;

  var leyenda;
  var grilla;
  var mensajeCalendario;
  var dialogo;
  var formulario;
  var tituloDialogo;
  var campoTitulo;
  var campoDescripcion;
  var campoArea;
  var campoEstado;
  var campoResponsable;
  var campoInicio;
  var campoFin;
  var campoSeguimiento;
  var mensajeDialogo;
  var botonGuardar;
  var botonEliminar;
  var botonCompletar;
  var botonCancelar;

  var ocupado = false;

  // ---------------------------------------------------------------------------
  // Utilidades
  // ---------------------------------------------------------------------------

  function normalizarNombre(texto) {
    return String(texto || '').trim().normalize('NFC').toLocaleLowerCase('es');
  }

  function perfilPorNombre(nombre) {
    var buscado = normalizarNombre(nombre);
    if (!buscado) {
      return null;
    }
    for (var i = 0; i < perfiles.length; i += 1) {
      if (normalizarNombre(perfiles[i].nombre) === buscado) {
        return perfiles[i];
      }
    }
    return null;
  }

  function colorDe(id) {
    var perfil = perfilesPorId[id];
    return (perfil && perfil.color) || COLOR_SIN_PERFIL;
  }

  function dosDigitos(numero) {
    return (numero < 10 ? '0' : '') + numero;
  }

  // FullCalendar muestra y devuelve los horarios en la zona del navegador.
  function fechaAValorLocal(iso) {
    if (!iso) {
      return '';
    }
    var fecha = new Date(iso);
    if (isNaN(fecha.getTime())) {
      return '';
    }
    return fecha.getFullYear() + '-' + dosDigitos(fecha.getMonth() + 1) + '-' +
      dosDigitos(fecha.getDate()) + 'T' + dosDigitos(fecha.getHours()) + ':' +
      dosDigitos(fecha.getMinutes());
  }

  function valorLocalAFecha(valor) {
    if (!valor) {
      return null;
    }
    var fecha = new Date(valor);
    return isNaN(fecha.getTime()) ? null : fecha.toISOString();
  }

  function ahoraIso() {
    return new Date().toISOString();
  }

  function tareaVencida(tarea) {
    return tarea.estado !== 'hecho' && !!tarea.fin &&
      new Date(tarea.fin).getTime() < Date.now();
  }

  function textoONulo(valor) {
    var limpio = String(valor || '').trim();
    return limpio ? limpio : null;
  }

  function mostrarMensaje(texto, tipo) {
    mensajeCalendario.textContent = texto;
    mensajeCalendario.className = 'mensaje' + (tipo ? ' mensaje--' + tipo : '');
    mensajeCalendario.hidden = false;
  }

  function ocultarMensaje() {
    mensajeCalendario.textContent = '';
    mensajeCalendario.hidden = true;
  }

  function mostrarMensajeDialogo(texto, tipo) {
    mensajeDialogo.textContent = texto;
    mensajeDialogo.className = 'mensaje' + (tipo ? ' mensaje--' + tipo : '');
    mensajeDialogo.hidden = false;
  }

  function ocultarMensajeDialogo() {
    mensajeDialogo.textContent = '';
    mensajeDialogo.hidden = true;
  }

  function bloquearBotones(estado) {
    botonGuardar.disabled = estado;
    botonEliminar.disabled = estado;
    botonCompletar.disabled = estado;
  }

  // ---------------------------------------------------------------------------
  // Leyenda de socios
  // ---------------------------------------------------------------------------

  function ordenPerfil(perfil) {
    var nombre = normalizarNombre(perfil.nombre);
    if (nombre && nombre === normalizarNombre(SOCIOS.a)) {
      return 0;
    }
    if (nombre && nombre === normalizarNombre(SOCIOS.b)) {
      return 1;
    }
    return 2;
  }

  function perfilesOrdenados() {
    return perfiles.slice().sort(function (a, b) {
      var diferencia = ordenPerfil(a) - ordenPerfil(b);
      if (diferencia !== 0) {
        return diferencia;
      }
      return a.nombre.localeCompare(b.nombre, 'es');
    });
  }

  function renderizarLeyenda() {
    leyenda.innerHTML = '';

    if (!perfiles.length) {
      var sinPerfiles = document.createElement('span');
      sinPerfiles.className = 'texto-suave texto-chico';
      sinPerfiles.textContent = 'Todavía no hay perfiles con color.';
      leyenda.appendChild(sinPerfiles);
      return;
    }

    perfilesOrdenados().forEach(function (perfil) {
      var visible = visibles[perfil.id] !== false;

      var boton = document.createElement('button');
      boton.type = 'button';
      boton.className = 'leyenda__boton';
      boton.setAttribute('aria-pressed', visible ? 'true' : 'false');
      boton.title = visible ? 'Ocultar a ' + perfil.nombre : 'Mostrar a ' + perfil.nombre;

      var linea = document.createElement('span');
      linea.className = 'leyenda__linea';
      linea.style.backgroundColor = perfil.color;
      linea.setAttribute('aria-hidden', 'true');

      var nombre = document.createElement('span');
      nombre.textContent = perfil.nombre;

      boton.appendChild(linea);
      boton.appendChild(nombre);
      boton.addEventListener('click', function () {
        visibles[perfil.id] = !(visibles[perfil.id] !== false);
        renderizarLeyenda();
        aplicarVisibilidad();
      });
      leyenda.appendChild(boton);
    });
  }

  function aplicarVisibilidad() {
    if (!calendario) {
      return;
    }
    calendario.getEvents().forEach(function (evento) {
      var responsables = evento.extendedProps.responsables || [];
      var visible = responsables.some(function (id) {
        return visibles[id] !== false;
      });
      evento.setProp('display', visible ? 'auto' : 'none');
    });
  }

  // ---------------------------------------------------------------------------
  // Datos y eventos
  // ---------------------------------------------------------------------------

  async function cargarDatos() {
    if (!cliente || !calendario) {
      return;
    }

    try {
      var resultados = await Promise.all([
        cliente.from('perfiles').select('id, nombre, color'),
        cliente.from('tareas').select('*').not('inicio', 'is', null)
      ]);

      if (resultados[0].error) {
        throw resultados[0].error;
      }
      if (resultados[1].error) {
        throw resultados[1].error;
      }

      perfiles = resultados[0].data || [];
      tareas = resultados[1].data || [];

      var visiblesPrevios = visibles;
      perfilesPorId = {};
      visibles = {};
      perfiles.forEach(function (perfil) {
        perfilesPorId[perfil.id] = perfil;
        visibles[perfil.id] = visiblesPrevios[perfil.id] !== false;
      });

      renderizarLeyenda();
      renderizarEventos();
      ocultarMensaje();
    } catch (error) {
      mostrarMensaje('No se pudo cargar el calendario. Revisá la conexión.', 'error');
    }
  }

  function aEvento(tarea) {
    var responsables = Array.isArray(tarea.responsables)
      ? tarea.responsables.filter(Boolean)
      : [];
    var colores = responsables.map(colorDe);
    var vencida = tareaVencida(tarea);

    var evento = {
      id: tarea.id,
      title: tarea.titulo,
      start: tarea.inicio,
      allDay: false,
      textColor: '#ffffff',
      classNames: [],
      extendedProps: {
        tarea: tarea,
        responsables: responsables,
        colores: colores,
        vencida: vencida
      }
    };

    if (tarea.fin && new Date(tarea.fin).getTime() > new Date(tarea.inicio).getTime()) {
      evento.end = tarea.fin;
    }

    if (colores.length > 1) {
      evento.classNames.push('evento-compartido');
    } else {
      evento.backgroundColor = colores[0] || COLOR_SIN_PERFIL;
      evento.borderColor = colores[0] || COLOR_SIN_PERFIL;
    }

    if (tarea.estado === 'hecho') {
      evento.classNames.push('evento-hecho');
    }

    return evento;
  }

  function renderizarEventos() {
    calendario.removeAllEvents();
    tareas.forEach(function (tarea) {
      if (tarea.inicio) {
        calendario.addEvent(aEvento(tarea));
      }
    });
    aplicarVisibilidad();
  }

  // Regla de la sección 7: avisar (sin bloquear) si alguien pasa de 3 tareas en curso.
  function avisarEnCurso() {
    var conteo = {};
    tareas.forEach(function (tarea) {
      if (tarea.estado !== 'en curso') {
        return;
      }
      (tarea.responsables || []).forEach(function (id) {
        conteo[id] = (conteo[id] || 0) + 1;
      });
    });

    var avisos = [];
    Object.keys(conteo).forEach(function (id) {
      if (conteo[id] > 3) {
        var perfil = perfilesPorId[id];
        avisos.push((perfil ? perfil.nombre : 'Un socio') + ' tiene ' + conteo[id] +
          ' tareas en curso');
      }
    });

    if (avisos.length) {
      mostrarMensaje(avisos.join('. ') + '.', 'aviso');
    }
  }

  function responsablePorDefecto(area) {
    if (!perfiles.length) {
      return '';
    }
    if (area === 'clientes') {
      if (perfilesPorId[usuarioId]) {
        return usuarioId;
      }
      return perfiles[0].id;
    }

    var nombreSocio = (area === 'TikTok' || area === 'sistema/web') ? SOCIOS.b : SOCIOS.a;
    var perfil = perfilPorNombre(nombreSocio);
    if (perfil) {
      return perfil.id;
    }
    if (perfilesPorId[usuarioId]) {
      return usuarioId;
    }
    return perfiles[0].id;
  }

  // ---------------------------------------------------------------------------
  // Diálogo de tarea
  // ---------------------------------------------------------------------------

  function cargarOpcionesResponsable(seleccionado) {
    campoResponsable.innerHTML = '';

    if (!perfiles.length) {
      var vacia = document.createElement('option');
      vacia.value = '';
      vacia.textContent = 'Sin perfiles';
      campoResponsable.appendChild(vacia);
      return;
    }

    perfilesOrdenados().forEach(function (perfil) {
      var opcion = document.createElement('option');
      opcion.value = perfil.id;
      opcion.textContent = perfil.nombre;
      if (perfil.id === seleccionado) {
        opcion.selected = true;
      }
      campoResponsable.appendChild(opcion);
    });
  }

  function abrirDialogo() {
    if (!dialogo.open) {
      dialogo.showModal();
    }
  }

  function cerrarDialogo() {
    if (dialogo.open) {
      dialogo.close();
    }
  }

  function abrirCreacion(info) {
    tareaEditando = null;
    formulario.reset();
    ocultarMensajeDialogo();

    tituloDialogo.textContent = 'Nueva tarea';
    campoArea.value = AREA_INICIAL;
    campoEstado.value = 'pendiente';
    cargarOpcionesResponsable(responsablePorDefecto(AREA_INICIAL));
    campoInicio.value = info.start ? fechaAValorLocal(info.start.toISOString()) : '';
    campoFin.value = info.end ? fechaAValorLocal(info.end.toISOString()) : '';
    campoSeguimiento.value = '';
    campoDescripcion.value = '';
    botonEliminar.hidden = true;
    botonCompletar.hidden = true;
    botonGuardar.textContent = 'Crear tarea';

    abrirDialogo();
    campoTitulo.focus();
  }

  function abrirEdicion(info) {
    var tarea = info.event.extendedProps.tarea;
    tareaEditando = tarea;
    formulario.reset();
    ocultarMensajeDialogo();

    tituloDialogo.textContent = 'Editar tarea';
    campoTitulo.value = tarea.titulo || '';
    campoDescripcion.value = tarea.descripcion || '';
    campoArea.value = tarea.area;
    campoEstado.value = tarea.estado;
    cargarOpcionesResponsable(tarea.responsables && tarea.responsables[0]);
    campoInicio.value = info.event.start
      ? fechaAValorLocal(info.event.start.toISOString())
      : fechaAValorLocal(tarea.inicio);
    campoFin.value = info.event.end
      ? fechaAValorLocal(info.event.end.toISOString())
      : fechaAValorLocal(tarea.fin);
    campoSeguimiento.value = tarea.proximo_seguimiento || '';
    botonEliminar.hidden = false;
    botonCompletar.hidden = false;
    botonCompletar.textContent = tarea.estado === 'hecho' ? 'Reabrir' : 'Marcar hecha';
    botonGuardar.textContent = 'Guardar';

    abrirDialogo();
    campoTitulo.focus();
  }

  async function guardarTarea(evento) {
    evento.preventDefault();
    if (ocupado) {
      return;
    }
    ocultarMensajeDialogo();

    var titulo = campoTitulo.value.trim();
    if (!titulo) {
      mostrarMensajeDialogo('Escribí un título.', 'error');
      campoTitulo.focus();
      return;
    }
    if (!perfilesPorId[usuarioId]) {
      mostrarMensajeDialogo('Primero guardá tu perfil en Mi perfil.', 'error');
      return;
    }
    if (!campoResponsable.value) {
      mostrarMensajeDialogo('Elegí un responsable.', 'error');
      return;
    }

    var inicioValor = campoInicio.value;
    var finValor = campoFin.value;
    if (!inicioValor || !finValor) {
      mostrarMensajeDialogo('Completá el inicio y el fin.', 'error');
      return;
    }
    if (finValor <= inicioValor) {
      mostrarMensajeDialogo('El fin debe ser posterior al inicio.', 'error');
      return;
    }
    if (campoEstado.value === 'en espera' && !campoSeguimiento.value) {
      mostrarMensajeDialogo('Si la tarea está en espera, cargá el próximo seguimiento.', 'error');
      campoSeguimiento.focus();
      return;
    }

    var datos = {
      titulo: titulo,
      descripcion: textoONulo(campoDescripcion.value),
      area: campoArea.value,
      estado: campoEstado.value,
      responsables: [campoResponsable.value],
      inicio: valorLocalAFecha(inicioValor),
      fin: valorLocalAFecha(finValor),
      proximo_seguimiento: campoSeguimiento.value || null
    };

    if (tareaEditando && Array.isArray(tareaEditando.responsables) &&
        tareaEditando.responsables.length > 1 &&
        tareaEditando.responsables.indexOf(campoResponsable.value) !== -1) {
      datos.responsables = tareaEditando.responsables.slice();
    }

    if (datos.estado === 'hecho') {
      datos.completada_en = (tareaEditando && tareaEditando.completada_en) || ahoraIso();
    } else {
      datos.completada_en = null;
    }

    ocupado = true;
    bloquearBotones(true);
    try {
      var resultado = tareaEditando
        ? await cliente.from('tareas').update(datos).eq('id', tareaEditando.id)
        : await cliente.from('tareas').insert(datos);

      if (resultado.error) {
        mostrarMensajeDialogo('No se pudo guardar la tarea: ' + resultado.error.message, 'error');
        return;
      }

      cerrarDialogo();
      await cargarDatos();
      if (datos.estado === 'en curso') {
        avisarEnCurso();
      }
    } catch (error) {
      mostrarMensajeDialogo('No se pudo guardar la tarea. Revisá la conexión.', 'error');
    } finally {
      ocupado = false;
      bloquearBotones(false);
    }
  }

  async function eliminarTarea() {
    if (!tareaEditando || ocupado) {
      return;
    }
    if (!global.confirm('¿Eliminar la tarea "' + tareaEditando.titulo + '"?')) {
      return;
    }

    ocupado = true;
    bloquearBotones(true);
    try {
      var resultado = await cliente.from('tareas').delete().eq('id', tareaEditando.id);
      if (resultado.error) {
        mostrarMensajeDialogo('No se pudo eliminar la tarea: ' + resultado.error.message, 'error');
        return;
      }
      cerrarDialogo();
      await cargarDatos();
    } catch (error) {
      mostrarMensajeDialogo('No se pudo eliminar la tarea. Revisá la conexión.', 'error');
    } finally {
      ocupado = false;
      bloquearBotones(false);
    }
  }

  async function completarTarea() {
    if (!tareaEditando || ocupado) {
      return;
    }

    var nuevoEstado = tareaEditando.estado === 'hecho' ? 'pendiente' : 'hecho';
    ocupado = true;
    bloquearBotones(true);
    try {
      var resultado = await cliente.from('tareas').update({
        estado: nuevoEstado,
        completada_en: nuevoEstado === 'hecho' ? ahoraIso() : null
      }).eq('id', tareaEditando.id);

      if (resultado.error) {
        mostrarMensajeDialogo('No se pudo cambiar el estado: ' + resultado.error.message, 'error');
        return;
      }
      cerrarDialogo();
      await cargarDatos();
    } catch (error) {
      mostrarMensajeDialogo('No se pudo cambiar el estado. Revisá la conexión.', 'error');
    } finally {
      ocupado = false;
      bloquearBotones(false);
    }
  }

  async function guardarMovimiento(info) {
    if (!info.event.start) {
      info.revert();
      return;
    }

    var inicioIso = info.event.start.toISOString();
    var finIso = info.event.end ? info.event.end.toISOString() : null;

    if (finIso && new Date(finIso).getTime() <= new Date(inicioIso).getTime()) {
      info.revert();
      return;
    }

    var tarea = info.event.extendedProps.tarea;
    try {
      var resultado = await cliente.from('tareas').update({
        inicio: inicioIso,
        fin: finIso
      }).eq('id', tarea.id);

      if (resultado.error) {
        info.revert();
        mostrarMensaje('No se pudo guardar el cambio. Se deshizo.', 'error');
        return;
      }

      tarea.inicio = inicioIso;
      tarea.fin = finIso;
      ocultarMensaje();
    } catch (error) {
      info.revert();
      mostrarMensaje('No se pudo guardar el cambio. Se deshizo.', 'error');
    }
  }

  // ---------------------------------------------------------------------------
  // Calendario
  // ---------------------------------------------------------------------------

  function crearCalendario() {
    calendario = new global.FullCalendar.Calendar(grilla, {
      locale: 'es',
      timeZone: 'local',
      initialView: 'timeGridWeek',
      firstDay: 1,
      headerToolbar: {
        left: 'prev,next today',
        center: 'title',
        right: ''
      },
      buttonText: { today: 'Hoy' },
      allDaySlot: false,
      slotMinTime: '07:00:00',
      slotMaxTime: '23:00:00',
      height: 'auto',
      selectable: true,
      selectMirror: true,
      editable: true,
      eventResizableFromStart: true,
      eventTimeFormat: {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      },
      slotLabelFormat: {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      },
      select: function (info) {
        abrirCreacion(info);
        calendario.unselect();
      },
      eventClick: function (info) {
        info.jsEvent.preventDefault();
        abrirEdicion(info);
      },
      eventDrop: function (info) {
        guardarMovimiento(info);
      },
      eventResize: function (info) {
        guardarMovimiento(info);
      },
      eventDidMount: function (info) {
        var colores = info.event.extendedProps.colores || [];
        if (colores.length > 1) {
          info.el.style.background = 'linear-gradient(90deg, ' +
            colores[0] + ' 50%, ' + colores[1] + ' 50%)';
          info.el.style.borderColor = colores[0];
        }
      },
      eventContent: function (argumento) {
        var contenido = document.createElement('div');
        contenido.className = 'evento-contenido';

        if (argumento.event.extendedProps.vencida) {
          var aviso = document.createElement('span');
          aviso.className = 'evento-aviso';
          aviso.textContent = '⚠';
          aviso.title = 'Tarea vencida';
          aviso.setAttribute('aria-label', 'Tarea vencida');
          contenido.appendChild(aviso);
        }

        if (argumento.timeText) {
          var hora = document.createElement('span');
          hora.className = 'evento-hora';
          hora.textContent = argumento.timeText;
          contenido.appendChild(hora);
        }

        var titulo = document.createElement('span');
        titulo.className = 'evento-titulo';
        titulo.textContent = argumento.event.title;
        contenido.appendChild(titulo);

        return { domNodes: [contenido] };
      }
    });

    calendario.render();
  }

  function iniciar(sesion) {
    if (iniciado) {
      if (calendario) {
        calendario.updateSize();
      }
      cargarDatos();
      return;
    }

    cliente = Panel.auth && Panel.auth.cliente;
    usuarioId = sesion && sesion.user ? sesion.user.id : null;

    leyenda = document.getElementById('calendario-leyenda');
    grilla = document.getElementById('calendario-grilla');
    mensajeCalendario = document.getElementById('calendario-mensaje');
    dialogo = document.getElementById('dialogo-tarea');
    formulario = document.getElementById('formulario-tarea');

    if (!cliente || !leyenda || !grilla || !mensajeCalendario || !dialogo || !formulario) {
      return;
    }

    if (!global.FullCalendar || typeof global.FullCalendar.Calendar !== 'function') {
      mostrarMensaje('No se pudo cargar FullCalendar. Revisá la conexión.', 'error');
      return;
    }

    tituloDialogo = document.getElementById('titulo-dialogo-tarea');
    campoTitulo = document.getElementById('tarea-titulo');
    campoDescripcion = document.getElementById('tarea-descripcion');
    campoArea = document.getElementById('tarea-area');
    campoEstado = document.getElementById('tarea-estado');
    campoResponsable = document.getElementById('tarea-responsable');
    campoInicio = document.getElementById('tarea-inicio');
    campoFin = document.getElementById('tarea-fin');
    campoSeguimiento = document.getElementById('tarea-seguimiento');
    mensajeDialogo = document.getElementById('tarea-mensaje');
    botonGuardar = formulario.querySelector('button[type="submit"]');
    botonEliminar = document.getElementById('tarea-eliminar');
    botonCompletar = document.getElementById('tarea-completar');
    botonCancelar = document.getElementById('tarea-cancelar');

    crearCalendario();

    formulario.addEventListener('submit', guardarTarea);
    botonCancelar.addEventListener('click', cerrarDialogo);
    botonEliminar.addEventListener('click', eliminarTarea);
    botonCompletar.addEventListener('click', completarTarea);
    campoArea.addEventListener('change', function () {
      if (!tareaEditando) {
        campoResponsable.value = responsablePorDefecto(campoArea.value);
      }
    });
    dialogo.addEventListener('close', function () {
      tareaEditando = null;
      calendario.unselect();
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && iniciado && !dialogo.open) {
        cargarDatos();
      }
    });

    iniciado = true;
    cargarDatos();
  }

  Panel.calendario = { iniciar: iniciar };
})(window);
