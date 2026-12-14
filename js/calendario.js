// Tareas compartidas y calendario semanal: datos, editor y vista.
(function (global) {
  'use strict';

  var Panel = global.Panel = global.Panel || {};

  var SOCIOS = (global.PanelConfig && global.PanelConfig.socios) || { a: '', b: '' };
  var COLOR_SIN_PERFIL = '#5b6470';
  var AREA_INICIAL = 'prospección';

  // ---------------------------------------------------------------------------
  // Estado compartido por Inicio, Calendario y Pendientes
  // ---------------------------------------------------------------------------

  var cliente = null;
  var usuarioId = null;
  var iniciado = false;
  var perfiles = [];
  var perfilesPorId = {};
  var tareas = [];
  var series = [];
  var seriesPorId = {};
  var prospectos = [];
  var errorCarga = null;
  var suscriptores = [];
  var avisoTimer = null;

  function estadoActual() {
    return {
      perfiles: perfiles,
      tareas: tareas,
      series: series,
      prospectos: prospectos,
      error: errorCarga
    };
  }

  function alCambiar(manejador) {
    suscriptores.push(manejador);
    manejador(estadoActual());
    return function () {
      var indice = suscriptores.indexOf(manejador);
      if (indice !== -1) {
        suscriptores.splice(indice, 1);
      }
    };
  }

  function notificar() {
    var estado = estadoActual();
    suscriptores.slice().forEach(function (manejador) {
      manejador(estado);
    });
  }

  async function recargar() {
    if (!cliente) {
      return;
    }
    try {
      var resultados = await Promise.all([
        cliente.from('perfiles').select('id, nombre, color'),
        cliente.from('tareas').select('*'),
        cliente.from('series').select('*'),
        cliente.from('prospectos')
          .select('id, nombre, contacto, estado, proximo_seguimiento, responsable, notas')
      ]);

      resultados.forEach(function (resultado) {
        if (resultado.error) {
          throw resultado.error;
        }
      });

      perfiles = resultados[0].data || [];
      tareas = resultados[1].data || [];
      series = resultados[2].data || [];
      prospectos = resultados[3].data || [];
      perfilesPorId = {};
      perfiles.forEach(function (perfil) {
        perfilesPorId[perfil.id] = perfil;
      });
      seriesPorId = {};
      series.forEach(function (serie) {
        seriesPorId[serie.id] = serie;
      });
      errorCarga = null;
      notificar();
    } catch (error) {
      errorCarga = 'No se pudieron cargar los datos. Revisá la conexión.';
      notificar();
    }
  }

  // ---------------------------------------------------------------------------
  // Utilidades
  // ---------------------------------------------------------------------------

  function dosDigitos(numero) {
    return (numero < 10 ? '0' : '') + numero;
  }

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
      return String(a.nombre).localeCompare(String(b.nombre), 'es');
    });
  }

  function perfilDe(id) {
    return perfilesPorId[id] || null;
  }

  function nombreDe(id) {
    var perfil = perfilDe(id);
    return perfil ? perfil.nombre : '';
  }

  function colorDe(id) {
    var perfil = perfilDe(id);
    return (perfil && perfil.color) || COLOR_SIN_PERFIL;
  }

  function coloresDe(tarea) {
    var responsables = Array.isArray(tarea.responsables) ? tarea.responsables : [];
    return responsables.filter(Boolean).map(colorDe);
  }

  function buscarTarea(id) {
    for (var i = 0; i < tareas.length; i += 1) {
      if (tareas[i].id === id) {
        return tareas[i];
      }
    }
    return null;
  }

  function serieDe(tarea) {
    if (!tarea || !tarea.serie_id) {
      return null;
    }
    return seriesPorId[tarea.serie_id] || null;
  }

  function esRepetida(tarea) {
    return !!(tarea && tarea.serie_id);
  }

  function fechaOriginal(tarea) {
    if (!tarea) {
      return hoyLocal();
    }
    if (tarea.fecha_original) {
      return String(tarea.fecha_original).slice(0, 10);
    }
    if (tarea.inicio) {
      return fechaLocal(tarea.inicio);
    }
    return hoyLocal();
  }

  function fechaMenosUnDia(fecha) {
    var valor = new Date(String(fecha) + 'T12:00:00');
    if (isNaN(valor.getTime())) {
      return fecha;
    }
    valor.setDate(valor.getDate() - 1);
    return valor.getFullYear() + '-' + dosDigitos(valor.getMonth() + 1) + '-' +
      dosDigitos(valor.getDate());
  }

  function fechaMayor(a, b) {
    return a > b ? a : b;
  }

  function diaSemanaDeFecha(fecha) {
    var valor = new Date(String(fecha) + 'T12:00:00');
    if (isNaN(valor.getTime())) {
      return 0;
    }
    return ((valor.getDay() + 6) % 7) + 1;
  }

  function diaSemanaDeISO(iso) {
    return diaSemanaDeFecha(fechaLocal(iso));
  }

  function horaLocalConSegundos(iso) {
    var valor = new Date(iso);
    if (isNaN(valor.getTime())) {
      return '';
    }
    return dosDigitos(valor.getHours()) + ':' + dosDigitos(valor.getMinutes()) + ':' +
      dosDigitos(valor.getSeconds());
  }

  function minutosEntre(inicio, fin) {
    var desde = new Date(inicio);
    var hasta = new Date(fin);
    if (isNaN(desde.getTime()) || isNaN(hasta.getTime())) {
      return 0;
    }
    return Math.round((hasta.getTime() - desde.getTime()) / 60000);
  }

  function fechaCorta(fecha) {
    if (!fecha) {
      return '';
    }
    var partes = String(fecha).slice(0, 10).split('-');
    if (partes.length !== 3) {
      return String(fecha);
    }
    return partes[2] + '/' + partes[1] + '/' + partes[0];
  }

  function tareaVencida(tarea) {
    return tarea.estado !== 'hecho' && !!tarea.fin &&
      new Date(tarea.fin).getTime() < Date.now();
  }

  function fechaHoraLocal(fecha) {
    if (!fecha) {
      return '';
    }
    var valor = fecha instanceof Date ? fecha : new Date(fecha);
    if (isNaN(valor.getTime())) {
      return '';
    }
    return valor.getFullYear() + '-' + dosDigitos(valor.getMonth() + 1) + '-' +
      dosDigitos(valor.getDate()) + 'T' + dosDigitos(valor.getHours()) + ':' +
      dosDigitos(valor.getMinutes());
  }

  function fechaLocal(iso) {
    if (!iso) {
      return '';
    }
    var fecha = new Date(iso);
    if (isNaN(fecha.getTime())) {
      return '';
    }
    return fecha.getFullYear() + '-' + dosDigitos(fecha.getMonth() + 1) + '-' +
      dosDigitos(fecha.getDate());
  }

  function hoyLocal() {
    return fechaLocal(new Date().toISOString());
  }

  function valorLocalAFecha(valor) {
    if (!valor) {
      return null;
    }
    var fecha = new Date(valor);
    return isNaN(fecha.getTime()) ? null : fecha.toISOString();
  }

  function textoONulo(valor) {
    var limpio = String(valor || '').trim();
    return limpio ? limpio : null;
  }

  function responsablePorDefecto(area) {
    if (!perfiles.length) {
      return '';
    }
    if (area === 'clientes' && perfilesPorId[usuarioId]) {
      return usuarioId;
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

  function mostrarAvisoTareas(texto) {
    var aviso = document.getElementById('aviso-tareas');
    if (!aviso) {
      return;
    }
    aviso.textContent = texto;
    aviso.hidden = false;
    if (avisoTimer) {
      global.clearTimeout(avisoTimer);
    }
    avisoTimer = global.setTimeout(function () {
      aviso.hidden = true;
    }, 8000);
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
        avisos.push((nombreDe(id) || 'Un socio') + ' tiene ' + conteo[id] +
          ' tareas en curso');
      }
    });

    if (avisos.length) {
      mostrarAvisoTareas(avisos.join('. ') + '.');
    }
  }

  // ---------------------------------------------------------------------------
  // Editor de tareas (compartido por las tres secciones)
  // ---------------------------------------------------------------------------

  var dialogo;
  var formulario;
  var tituloDialogo;
  var campoTitulo;
  var campoDescripcion;
  var campoArea;
  var campoEstado;
  var contenedorResponsables;
  var campoInicio;
  var campoFin;
  var campoSeguimiento;
  var mensajeDialogo;
  var botonGuardar;
  var botonEliminar;
  var botonCompletar;
  var botonCancelar;
  var campoRepetir;
  var cajaRepeticion;
  var campoDias;
  var campoHasta;
  var notaRepeticion;
  var dialogoAlcance;
  var textoAlcance;
  var alcanceResolver = null;
  var tareaEditando = null;
  var ocupado = false;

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

  function seleccionadosResponsables() {
    var marcados = contenedorResponsables.querySelectorAll('input:checked');
    return Array.prototype.map.call(marcados, function (input) {
      return input.value;
    });
  }

  function actualizarResponsables() {
    var marcados = seleccionadosResponsables();
    var inputs = contenedorResponsables.querySelectorAll('input');
    Array.prototype.forEach.call(inputs, function (input) {
      input.disabled = !input.checked && marcados.length >= 2;
    });
  }

  function pintarResponsables(seleccionados) {
    contenedorResponsables.innerHTML = '';

    if (!perfiles.length) {
      var vacio = document.createElement('p');
      vacio.className = 'texto-suave texto-chico';
      vacio.textContent = 'Todavía no hay perfiles. Guardá el tuyo en Mi perfil.';
      contenedorResponsables.appendChild(vacio);
      return;
    }

    perfilesOrdenados().forEach(function (perfil) {
      var etiqueta = document.createElement('label');
      etiqueta.className = 'responsable__opcion';

      var input = document.createElement('input');
      input.type = 'checkbox';
      input.value = perfil.id;
      input.name = 'responsable';
      input.checked = seleccionados.indexOf(perfil.id) !== -1;
      input.addEventListener('change', actualizarResponsables);

      var color = document.createElement('span');
      color.className = 'responsable__color';
      color.style.backgroundColor = perfil.color || COLOR_SIN_PERFIL;
      color.setAttribute('aria-hidden', 'true');

      var nombre = document.createElement('span');
      nombre.textContent = perfil.nombre;

      etiqueta.appendChild(input);
      etiqueta.appendChild(color);
      etiqueta.appendChild(nombre);
      contenedorResponsables.appendChild(etiqueta);
    });

    actualizarResponsables();
  }

  var DIAS = [
    { valor: 1, corto: 'Lun', largo: 'lunes' },
    { valor: 2, corto: 'Mar', largo: 'martes' },
    { valor: 3, corto: 'Mié', largo: 'miércoles' },
    { valor: 4, corto: 'Jue', largo: 'jueves' },
    { valor: 5, corto: 'Vie', largo: 'viernes' },
    { valor: 6, corto: 'Sáb', largo: 'sábado' },
    { valor: 7, corto: 'Dom', largo: 'domingo' }
  ];

  function crearDias() {
    campoDias.innerHTML = '';
    DIAS.forEach(function (dia) {
      var etiqueta = document.createElement('label');
      etiqueta.className = 'dia-semana';

      var input = document.createElement('input');
      input.type = 'checkbox';
      input.value = String(dia.valor);
      input.name = 'dia-repeticion';

      var texto = document.createElement('span');
      texto.textContent = dia.corto;

      etiqueta.appendChild(input);
      etiqueta.appendChild(texto);
      campoDias.appendChild(etiqueta);
    });
  }

  function diasSeleccionados() {
    var marcados = campoDias.querySelectorAll('input:checked');
    return Array.prototype.map.call(marcados, function (input) {
      return Number(input.value);
    });
  }

  function pintarDias(seleccionados, deshabilitados) {
    Array.prototype.forEach.call(campoDias.querySelectorAll('input'), function (input) {
      input.checked = seleccionados.indexOf(Number(input.value)) !== -1;
      input.disabled = !!deshabilitados;
    });
  }

  function asegurarDiaInicio() {
    if (!campoRepetir.checked || campoRepetir.disabled) {
      return;
    }
    var fecha = campoInicio.value.slice(0, 10);
    if (!fecha) {
      return;
    }
    var dia = diaSemanaDeFecha(fecha);
    var marcados = diasSeleccionados();
    if (dia && marcados.indexOf(dia) === -1) {
      marcados.push(dia);
      pintarDias(marcados, false);
    }
  }

  function actualizarRepeticion() {
    cajaRepeticion.hidden = !campoRepetir.checked;
  }

  function nombreDia(dia) {
    for (var i = 0; i < DIAS.length; i += 1) {
      if (DIAS[i].valor === Number(dia)) {
        return DIAS[i].largo;
      }
    }
    return '';
  }

  function textoRepeticion(serie) {
    var texto = 'Se repite los ' + nombreDia(serie.dia_semana) + ' a las ' +
      String(serie.hora_inicio || '').slice(0, 5);
    if (serie.hasta) {
      texto += ', hasta el ' + fechaCorta(serie.hasta);
    }
    return texto + '.';
  }

  function crearMarcaRepeticion() {
    var marca = document.createElement('span');
    marca.className = 'repeticion-marca';
    marca.textContent = '↻';
    marca.title = 'Se repite semanalmente';
    marca.setAttribute('aria-label', 'Se repite semanalmente');
    return marca;
  }

  function preguntarAlcance(texto) {
    if (!dialogoAlcance) {
      return Promise.resolve('esta');
    }
    textoAlcance.textContent = texto;
    if (!dialogoAlcance.open) {
      dialogoAlcance.showModal();
    }
    return new Promise(function (resolver) {
      alcanceResolver = resolver;
    });
  }

  function resolverAlcance(valor) {
    if (alcanceResolver) {
      var resolver = alcanceResolver;
      alcanceResolver = null;
      resolver(valor);
    }
    if (dialogoAlcance && dialogoAlcance.open) {
      dialogoAlcance.close();
    }
  }

  function iniciarAlcance() {
    dialogoAlcance = document.getElementById('dialogo-alcance');
    textoAlcance = document.getElementById('alcance-texto');
    if (!dialogoAlcance || !textoAlcance) {
      return;
    }

    document.getElementById('alcance-cancelar').addEventListener('click', function () {
      resolverAlcance(null);
    });
    document.getElementById('alcance-esta').addEventListener('click', function () {
      resolverAlcance('esta');
    });
    document.getElementById('alcance-siguientes').addEventListener('click', function () {
      resolverAlcance('siguientes');
    });
    dialogoAlcance.addEventListener('close', function () {
      if (alcanceResolver) {
        var resolver = alcanceResolver;
        alcanceResolver = null;
        resolver(null);
      }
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

  function abrir(tarea, opciones) {
    opciones = opciones || {};
    tareaEditando = tarea || null;
    formulario.reset();
    ocultarMensajeDialogo();

    tituloDialogo.textContent = tarea ? 'Editar tarea' : 'Nueva tarea';
    campoTitulo.value = tarea ? (tarea.titulo || '') : (opciones.titulo || '');
    campoDescripcion.value = tarea ? (tarea.descripcion || '') : '';
    campoArea.value = tarea ? tarea.area : AREA_INICIAL;
    campoEstado.value = tarea ? tarea.estado : 'pendiente';
    campoSeguimiento.value = tarea ? (tarea.proximo_seguimiento || '') : '';

    if (tarea && Array.isArray(tarea.responsables) && tarea.responsables.length) {
      pintarResponsables(tarea.responsables.slice(0, 2));
    } else {
      pintarResponsables([responsablePorDefecto(campoArea.value)]);
    }

    var inicio = '';
    var fin = '';
    if (tarea) {
      inicio = fechaHoraLocal(tarea.inicio);
      fin = fechaHoraLocal(tarea.fin);
      if (!inicio && !fin && opciones.programar) {
        inicio = hoyLocal() + 'T09:00';
        fin = hoyLocal() + 'T10:00';
      }
    } else if (opciones.inicio || opciones.fin) {
      inicio = fechaHoraLocal(opciones.inicio);
      fin = fechaHoraLocal(opciones.fin);
    } else if (opciones.programar) {
      inicio = hoyLocal() + 'T09:00';
      fin = hoyLocal() + 'T10:00';
    }
    campoInicio.value = inicio;
    campoFin.value = fin;

    var serie = serieDe(tarea);
    campoRepetir.checked = !!serie;
    campoRepetir.disabled = !!serie;
    cajaRepeticion.hidden = !serie;
    campoHasta.disabled = !!serie;
    if (serie) {
      pintarDias([Number(serie.dia_semana)], true);
      campoHasta.value = serie.hasta || '';
      notaRepeticion.hidden = false;
      notaRepeticion.textContent = textoRepeticion(serie);
    } else {
      pintarDias([], false);
      campoHasta.value = '';
      notaRepeticion.hidden = true;
      notaRepeticion.textContent = '';
    }

    botonEliminar.hidden = !tarea;
    botonCompletar.hidden = !tarea;
    if (tarea) {
      botonCompletar.textContent = tarea.estado === 'hecho' ? 'Reabrir' : 'Marcar hecha';
    }
    botonGuardar.textContent = tarea ? 'Guardar' : 'Crear tarea';

    abrirDialogo();
    campoTitulo.focus();
  }

  function abrirNueva(opciones) {
    abrir(null, opciones);
  }

  function datosFormulario() {
    var datos = {
      titulo: campoTitulo.value.trim(),
      descripcion: textoONulo(campoDescripcion.value),
      area: campoArea.value,
      estado: campoEstado.value,
      responsables: seleccionadosResponsables(),
      inicio: valorLocalAFecha(campoInicio.value),
      fin: valorLocalAFecha(campoFin.value),
      proximo_seguimiento: campoSeguimiento.value || null
    };

    if (datos.estado === 'hecho') {
      datos.completada_en = (tareaEditando && tareaEditando.completada_en) || new Date().toISOString();
    } else {
      datos.completada_en = null;
    }

    return datos;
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

    var responsables = seleccionadosResponsables();
    if (!responsables.length) {
      mostrarMensajeDialogo('Elegí al menos un responsable.', 'error');
      return;
    }
    if (responsables.length > 2) {
      mostrarMensajeDialogo('Una tarea puede tener como máximo dos responsables.', 'error');
      return;
    }

    var inicioValor = campoInicio.value;
    var finValor = campoFin.value;
    if (!inicioValor !== !finValor) {
      mostrarMensajeDialogo('Completá los dos horarios o dejá los dos vacíos.', 'error');
      return;
    }
    if (inicioValor && finValor && finValor <= inicioValor) {
      mostrarMensajeDialogo('El fin debe ser posterior al inicio.', 'error');
      return;
    }
    if (campoEstado.value === 'en espera' && !campoSeguimiento.value) {
      mostrarMensajeDialogo('Si la tarea está en espera, cargá el próximo seguimiento.', 'error');
      campoSeguimiento.focus();
      return;
    }

    var serie = tareaEditando ? serieDe(tareaEditando) : null;
    var quiereRepetir = campoRepetir.checked;
    var dias = diasSeleccionados();
    var fechaInicio = inicioValor ? inicioValor.slice(0, 10) : '';
    var diaInicio = fechaInicio ? diaSemanaDeFecha(fechaInicio) : 0;

    if (quiereRepetir) {
      if (!inicioValor || !finValor) {
        mostrarMensajeDialogo('Para repetir, completá inicio y fin.', 'error');
        return;
      }
      if (!dias.length) {
        mostrarMensajeDialogo('Elegí al menos un día de repetición.', 'error');
        return;
      }
      if (!serie && dias.indexOf(diaInicio) === -1) {
        mostrarMensajeDialogo('El día del inicio tiene que estar entre los días elegidos.', 'error');
        return;
      }
      if (!serie && campoHasta.value && campoHasta.value < fechaInicio) {
        mostrarMensajeDialogo('La repetición no puede terminar antes de empezar.', 'error');
        return;
      }
    }

    var datos = datosFormulario();

    if (serie) {
      var alcance = await preguntarAlcance(
        '¿Aplicar los cambios solo a esta tarea o también a las siguientes?'
      );
      if (!alcance) {
        return;
      }

      ocupado = true;
      bloquearBotones(true);
      try {
        if (alcance === 'esta') {
          var resultado = await cliente.from('tareas').update(datos).eq('id', tareaEditando.id);
          if (resultado.error) {
            mostrarMensajeDialogo('No se pudo guardar la tarea: ' + resultado.error.message, 'error');
            return;
          }
          cerrarDialogo();
          await recargar();
        } else {
          var aplicado = await aplicarCambiosSiguientes(tareaEditando, serie, datos);
          if (!aplicado.ok) {
            mostrarMensajeDialogo(aplicado.mensaje, 'error');
            return;
          }
          cerrarDialogo();
          await recargar();
          if (aplicado.aviso) {
            mostrarAvisoTareas(aplicado.aviso);
          }
        }

        if (datos.estado === 'en curso') {
          avisarEnCurso();
        }
      } catch (error) {
        mostrarMensajeDialogo('No se pudo guardar la tarea. Revisá la conexión.', 'error');
      } finally {
        ocupado = false;
        bloquearBotones(false);
      }
      return;
    }

    if (quiereRepetir) {
      ocupado = true;
      bloquearBotones(true);
      try {
        var creado = await crearRepeticion(tareaEditando, datos, {
          dias: dias,
          fechaInicio: fechaInicio,
          diaInicio: diaInicio,
          horaInicio: horaLocalConSegundos(datos.inicio),
          duracion: minutosEntre(datos.inicio, datos.fin),
          hasta: campoHasta.value || null
        });

        if (!creado.ok) {
          mostrarMensajeDialogo(creado.mensaje, 'error');
          return;
        }

        cerrarDialogo();
        await recargar();
        if (datos.estado === 'en curso') {
          avisarEnCurso();
        }
        if (creado.aviso) {
          mostrarAvisoTareas(creado.aviso);
        }
      } catch (error) {
        mostrarMensajeDialogo('No se pudo guardar la repetición. Revisá la conexión.', 'error');
      } finally {
        ocupado = false;
        bloquearBotones(false);
      }
      return;
    }

    ocupado = true;
    bloquearBotones(true);
    try {
      var guardado = tareaEditando
        ? await cliente.from('tareas').update(datos).eq('id', tareaEditando.id)
        : await cliente.from('tareas').insert(datos);

      if (guardado.error) {
        mostrarMensajeDialogo('No se pudo guardar la tarea: ' + guardado.error.message, 'error');
        return;
      }

      cerrarDialogo();
      await recargar();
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

  async function generarSeries() {
    if (!cliente) {
      return { ok: false, mensaje: 'Supabase no está configurado.' };
    }
    try {
      var resultado = await cliente.rpc('generar_tareas_series');
      if (resultado.error) {
        var detalle = resultado.error.message || 'Error desconocido de Supabase.';
        if (resultado.error.code === 'PGRST202') {
          detalle = 'La API no encuentra la función generar_tareas_series. ' +
            'Volvé a ejecutar supabase/recurrencia.sql (refresca la caché de la API).';
        }
        if (global.console && typeof global.console.warn === 'function') {
          global.console.warn('No se pudieron generar las repeticiones:', resultado.error);
        }
        return { ok: false, mensaje: detalle };
      }
      return { ok: true };
    } catch (error) {
      var mensaje = (error && error.message) || 'No se pudo llamar a Supabase.';
      if (global.console && typeof global.console.warn === 'function') {
        global.console.warn('No se pudieron generar las repeticiones:', error);
      }
      return { ok: false, mensaje: mensaje };
    }
  }

  async function borrarSeries(creadas) {
    var ids = (creadas || []).map(function (serie) {
      return serie.id;
    });
    if (!ids.length) {
      return;
    }
    try {
      await cliente.from('tareas').delete().in('serie_id', ids);
      await cliente.from('series').delete().in('id', ids);
    } catch (error) {
      // Se muestra el error original del guardado.
    }
  }

  async function crearRepeticion(tareaExistente, datos, repeticion) {
    var hoy = hoyLocal();
    var seriesData = repeticion.dias.map(function (dia) {
      // La primera tarea se inserta a mano, así que la serie del día de inicio
      // arranca después de esa fecha. Si el inicio quedó en el pasado, se
      // marca hasta ayer para que la generación incluya el día de hoy.
      var generado;
      if (dia === repeticion.diaInicio) {
        generado = repeticion.fechaInicio >= hoy
          ? repeticion.fechaInicio
          : fechaMenosUnDia(hoy);
      }
      return {
        titulo: datos.titulo,
        descripcion: datos.descripcion,
        area: datos.area,
        responsables: datos.responsables,
        dia_semana: dia,
        hora_inicio: repeticion.horaInicio,
        duracion_min: repeticion.duracion,
        desde: repeticion.fechaInicio,
        hasta: repeticion.hasta,
        generado_hasta: generado || null
      };
    });

    var insercion = await cliente.from('series').insert(seriesData).select('*');
    if (insercion.error) {
      return {
        ok: false,
        mensaje: 'No se pudo guardar la repetición: ' + insercion.error.message
      };
    }

    var creadas = insercion.data || [];
    var serieInicio = null;
    creadas.forEach(function (serie) {
      if (Number(serie.dia_semana) === repeticion.diaInicio) {
        serieInicio = serie;
      }
    });

    if (!serieInicio) {
      await borrarSeries(creadas);
      return { ok: false, mensaje: 'No se pudo preparar la repetición.' };
    }

    var datosTarea = Object.assign({}, datos, {
      serie_id: serieInicio.id,
      fecha_original: repeticion.fechaInicio
    });

    var guardado = tareaExistente
      ? await cliente.from('tareas').update(datosTarea).eq('id', tareaExistente.id)
      : await cliente.from('tareas').insert(datosTarea);

    if (guardado.error) {
      await borrarSeries(creadas);
      return {
        ok: false,
        mensaje: 'No se pudo guardar la tarea: ' + guardado.error.message
      };
    }

    var generacion = await generarSeries();
    if (!generacion.ok) {
      return {
        ok: true,
        aviso: 'La repetición se guardó, pero falló la generación de tareas futuras. ' +
          'Detalle: ' + (generacion.mensaje || 'sin detalle') +
          '. Revisá supabase/recurrencia.sql.'
      };
    }
    return { ok: true };
  }

  async function aplicarCambiosSiguientes(tarea, serie, datos) {
    var cutoff = fechaOriginal(tarea);
    var horaInicio = horaLocalConSegundos(datos.inicio);
    var duracion = minutosEntre(datos.inicio, datos.fin);
    var dia = diaSemanaDeISO(datos.inicio);

    if (!horaInicio || duracion <= 0 || !dia) {
      return {
        ok: false,
        mensaje: 'Para aplicar a las siguientes, completá inicio y fin.'
      };
    }

    var actualizacionSerie = await cliente.from('series').update({
      titulo: datos.titulo,
      descripcion: datos.descripcion,
      area: datos.area,
      responsables: datos.responsables,
      hora_inicio: horaInicio,
      duracion_min: duracion,
      dia_semana: dia,
      // Si la fecha cambió, se marca hasta la fecha nueva para no duplicarla.
      generado_hasta: fechaMayor(cutoff, fechaLocal(datos.inicio))
    }).eq('id', serie.id);

    if (actualizacionSerie.error) {
      return {
        ok: false,
        mensaje: 'No se pudo actualizar la repetición: ' + actualizacionSerie.error.message
      };
    }

    var hecha = tarea.estado === 'hecho';
    if (!hecha) {
      var actualizacionTarea = await cliente.from('tareas').update(datos).eq('id', tarea.id);
      if (actualizacionTarea.error) {
        return {
          ok: false,
          mensaje: 'No se pudo guardar la tarea: ' + actualizacionTarea.error.message
        };
      }
    }

    var borrado = await cliente.from('tareas').delete()
      .eq('serie_id', serie.id)
      .gt('fecha_original', cutoff)
      .neq('estado', 'hecho');

    if (borrado.error) {
      return {
        ok: false,
        mensaje: 'No se pudieron actualizar las siguientes tareas: ' + borrado.error.message
      };
    }

    var generacion = await generarSeries();
    return {
      ok: true,
      aviso: hecha
        ? 'Se actualizaron las siguientes. La tarea hecha no se modificó.'
        : (generacion.ok
          ? null
          : 'Se actualizaron las siguientes, pero falló la generación: ' +
            (generacion.mensaje || 'sin detalle') + '. Revisá supabase/recurrencia.sql.')
    };
  }

  async function eliminarRecurrente(tarea, serie) {
    var cutoff = fechaOriginal(tarea);
    var nuevoHasta = fechaMenosUnDia(cutoff);

    if (nuevoHasta < serie.desde) {
      nuevoHasta = serie.desde;
    }
    if (serie.hasta && serie.hasta < nuevoHasta) {
      nuevoHasta = serie.hasta;
    }

    var actualizacion = await cliente.from('series').update({
      hasta: nuevoHasta,
      generado_hasta: cutoff
    }).eq('id', serie.id);

    if (actualizacion.error) {
      return {
        ok: false,
        mensaje: 'No se pudo cortar la repetición: ' + actualizacion.error.message
      };
    }

    if (tarea.estado !== 'hecho') {
      var borrarActual = await cliente.from('tareas').delete().eq('id', tarea.id);
      if (borrarActual.error) {
        return {
          ok: false,
          mensaje: 'No se pudo eliminar la tarea: ' + borrarActual.error.message
        };
      }
    }

    var borrarFuturas = await cliente.from('tareas').delete()
      .eq('serie_id', serie.id)
      .gt('fecha_original', cutoff)
      .neq('estado', 'hecho');

    if (borrarFuturas.error) {
      return {
        ok: false,
        mensaje: 'No se pudieron eliminar las siguientes tareas: ' + borrarFuturas.error.message
      };
    }

    return { ok: true };
  }

  async function actualizarHorario(id, inicio, fin) {
    try {
      var resultado = await cliente.from('tareas').update({
        inicio: inicio,
        fin: fin
      }).eq('id', id);

      if (resultado.error) {
        return { ok: false };
      }
      return { ok: true };
    } catch (error) {
      return { ok: false };
    }
  }

  async function eliminarTarea() {
    if (!tareaEditando || ocupado) {
      return;
    }

    var serie = serieDe(tareaEditando);
    var alcance = null;
    if (serie) {
      alcance = await preguntarAlcance('¿Eliminar solo esta tarea o también las siguientes?');
      if (!alcance) {
        return;
      }
    } else if (!global.confirm('¿Eliminar la tarea "' + tareaEditando.titulo + '"?')) {
      return;
    }

    ocupado = true;
    bloquearBotones(true);
    try {
      if (serie && alcance === 'siguientes') {
        var eliminado = await eliminarRecurrente(tareaEditando, serie);
        if (!eliminado.ok) {
          mostrarMensajeDialogo(eliminado.mensaje, 'error');
          return;
        }
      } else {
        var resultado = await cliente.from('tareas').delete().eq('id', tareaEditando.id);
        if (resultado.error) {
          mostrarMensajeDialogo('No se pudo eliminar la tarea: ' + resultado.error.message, 'error');
          return;
        }
      }
      cerrarDialogo();
      await recargar();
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
        completada_en: nuevoEstado === 'hecho' ? new Date().toISOString() : null
      }).eq('id', tareaEditando.id);

      if (resultado.error) {
        mostrarMensajeDialogo('No se pudo cambiar el estado: ' + resultado.error.message, 'error');
        return;
      }
      cerrarDialogo();
      await recargar();
    } catch (error) {
      mostrarMensajeDialogo('No se pudo cambiar el estado. Revisá la conexión.', 'error');
    } finally {
      ocupado = false;
      bloquearBotones(false);
    }
  }

  async function moverTarea(id, inicio, fin) {
    var tarea = buscarTarea(id);
    if (!tarea) {
      return { ok: false };
    }

    var serie = serieDe(tarea);
    if (!serie) {
      var normal = await actualizarHorario(id, inicio, fin);
      if (!normal.ok) {
        return normal;
      }
      await recargar();
      return { ok: true };
    }

    var alcance = await preguntarAlcance('¿Mover solo esta tarea o también las siguientes?');
    if (!alcance) {
      return { ok: false, cancelado: true };
    }

    if (alcance === 'esta') {
      var soloEsta = await actualizarHorario(id, inicio, fin);
      if (!soloEsta.ok) {
        return soloEsta;
      }
      await recargar();
      return { ok: true };
    }

    var cutoff = fechaOriginal(tarea);
    var horaInicio = horaLocalConSegundos(inicio);
    var duracion = minutosEntre(inicio, fin);
    var dia = diaSemanaDeISO(inicio);

    if (!horaInicio || duracion <= 0 || !dia) {
      return { ok: false };
    }

    var actualizacion = await cliente.from('series').update({
      hora_inicio: horaInicio,
      duracion_min: duracion,
      dia_semana: dia,
      // Si la fecha cambió, se marca hasta la fecha nueva para no duplicarla.
      generado_hasta: fechaMayor(cutoff, fechaLocal(inicio))
    }).eq('id', serie.id);

    if (actualizacion.error) {
      return { ok: false };
    }

    var hecha = tarea.estado === 'hecho';
    if (!hecha) {
      var moverActual = await actualizarHorario(id, inicio, fin);
      if (!moverActual.ok) {
        return moverActual;
      }
    }

    var borrado = await cliente.from('tareas').delete()
      .eq('serie_id', serie.id)
      .gt('fecha_original', cutoff)
      .neq('estado', 'hecho');

    if (borrado.error) {
      return { ok: false };
    }

    var generacion = await generarSeries();
    await recargar();
    return {
      ok: true,
      mensaje: hecha ? 'Se movieron las siguientes. La tarea hecha no se movió.' : null,
      aviso: generacion.ok
        ? null
        : 'Se movieron las siguientes, pero falló la generación: ' +
          (generacion.mensaje || 'sin detalle') + '. Revisá supabase/recurrencia.sql.'
    };
  }

  function iniciarEditor(sesion) {
    cliente = Panel.auth && Panel.auth.cliente;
    usuarioId = sesion && sesion.user ? sesion.user.id : null;

    dialogo = document.getElementById('dialogo-tarea');
    formulario = document.getElementById('formulario-tarea');
    if (!cliente || !dialogo || !formulario) {
      return false;
    }

    tituloDialogo = document.getElementById('titulo-dialogo-tarea');
    campoTitulo = document.getElementById('tarea-titulo');
    campoDescripcion = document.getElementById('tarea-descripcion');
    campoArea = document.getElementById('tarea-area');
    campoEstado = document.getElementById('tarea-estado');
    contenedorResponsables = document.getElementById('tarea-responsables');
    campoInicio = document.getElementById('tarea-inicio');
    campoFin = document.getElementById('tarea-fin');
    campoSeguimiento = document.getElementById('tarea-seguimiento');
    mensajeDialogo = document.getElementById('tarea-mensaje');
    botonGuardar = formulario.querySelector('button[type="submit"]');
    botonEliminar = document.getElementById('tarea-eliminar');
    botonCompletar = document.getElementById('tarea-completar');
    botonCancelar = document.getElementById('tarea-cancelar');
    campoRepetir = document.getElementById('tarea-repetir');
    cajaRepeticion = document.getElementById('tarea-repeticion');
    campoDias = document.getElementById('tarea-dias');
    campoHasta = document.getElementById('tarea-hasta');
    notaRepeticion = document.getElementById('tarea-repeticion-nota');

    if (!campoRepetir || !cajaRepeticion || !campoDias || !campoHasta || !notaRepeticion) {
      return false;
    }

    crearDias();
    iniciarAlcance();

    formulario.addEventListener('submit', guardarTarea);
    botonCancelar.addEventListener('click', cerrarDialogo);
    botonEliminar.addEventListener('click', eliminarTarea);
    botonCompletar.addEventListener('click', completarTarea);
    campoRepetir.addEventListener('change', function () {
      if (campoRepetir.checked) {
        if (!campoInicio.value || !campoFin.value) {
          campoInicio.value = hoyLocal() + 'T09:00';
          campoFin.value = hoyLocal() + 'T10:00';
        }
        asegurarDiaInicio();
      }
      actualizarRepeticion();
    });
    campoInicio.addEventListener('change', function () {
      if (campoRepetir.checked && !campoRepetir.disabled) {
        asegurarDiaInicio();
      }
    });
    campoArea.addEventListener('change', function () {
      if (!tareaEditando) {
        pintarResponsables([responsablePorDefecto(campoArea.value)]);
      }
    });
    dialogo.addEventListener('close', function () {
      tareaEditando = null;
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        recargar();
      }
    });

    return true;
  }

  function iniciar(sesion) {
    if (iniciado) {
      return;
    }
    if (!iniciarEditor(sesion)) {
      return;
    }
    iniciado = true;
    generarSeries().then(recargar, recargar);
  }

  Panel.tareas = {
    iniciar: iniciar,
    recargar: recargar,
    alCambiar: alCambiar,
    abrir: abrir,
    abrirNueva: abrirNueva,
    mover: moverTarea,
    buscar: buscarTarea,
    serieDe: serieDe,
    esRepetida: esRepetida,
    marcaRepeticion: crearMarcaRepeticion,
    perfiles: function () { return perfiles; },
    prospectos: function () { return prospectos; },
    perfilDe: perfilDe,
    nombreDe: nombreDe,
    colorDe: colorDe,
    coloresDe: coloresDe,
    perfilesOrdenados: perfilesOrdenados,
    esVencida: tareaVencida,
    fechaLocal: fechaLocal,
    hoyLocal: hoyLocal
  };

  // ---------------------------------------------------------------------------
  // Calendario semanal
  // ---------------------------------------------------------------------------

  var calendario = null;
  var calendarioIniciado = false;
  var visibles = {};
  var leyenda;
  var grilla;
  var mensajeCalendario;

  function mostrarMensaje(texto, tipo) {
    mensajeCalendario.textContent = texto;
    mensajeCalendario.className = 'mensaje' + (tipo ? ' mensaje--' + tipo : '');
    mensajeCalendario.hidden = false;
  }

  function ocultarMensaje() {
    mensajeCalendario.textContent = '';
    mensajeCalendario.hidden = true;
  }

  function renderizarLeyenda(datosPerfiles) {
    leyenda.innerHTML = '';

    if (!datosPerfiles.length) {
      var sinPerfiles = document.createElement('span');
      sinPerfiles.className = 'texto-suave texto-chico';
      sinPerfiles.textContent = 'Todavía no hay perfiles con color.';
      leyenda.appendChild(sinPerfiles);
      return;
    }

    Panel.tareas.perfilesOrdenados().forEach(function (perfil) {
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
        renderizarLeyenda(datosPerfiles);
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

  function aEvento(tarea) {
    var responsables = Array.isArray(tarea.responsables)
      ? tarea.responsables.filter(Boolean)
      : [];
    var colores = Panel.tareas.coloresDe(tarea);
    var vencida = Panel.tareas.esVencida(tarea);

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
        vencida: vencida,
        repite: !!tarea.serie_id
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

  function renderizarEventos(datosTareas) {
    if (!calendario) {
      return;
    }
    calendario.removeAllEvents();
    datosTareas.forEach(function (tarea) {
      if (tarea.inicio) {
        calendario.addEvent(aEvento(tarea));
      }
    });
    aplicarVisibilidad();
  }

  function render(datos) {
    var previos = visibles;
    visibles = {};
    datos.perfiles.forEach(function (perfil) {
      visibles[perfil.id] = previos[perfil.id] !== false;
    });

    renderizarLeyenda(datos.perfiles);
    renderizarEventos(datos.tareas);

    if (datos.error) {
      mostrarMensaje(datos.error, 'error');
    } else {
      ocultarMensaje();
    }
  }

  async function moverEvento(info) {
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
    var resultado = await Panel.tareas.mover(tarea.id, inicioIso, finIso);

    if (!resultado.ok) {
      info.revert();
      if (!resultado.cancelado) {
        mostrarMensaje('No se pudo guardar el cambio. Se deshizo.', 'error');
      }
      return;
    }

    if (resultado.mensaje) {
      mostrarMensaje(resultado.mensaje);
    } else if (resultado.aviso) {
      mostrarMensaje(resultado.aviso, 'aviso');
    } else {
      ocultarMensaje();
    }
  }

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
        Panel.tareas.abrirNueva({ inicio: info.start, fin: info.end });
        calendario.unselect();
      },
      eventClick: function (info) {
        info.jsEvent.preventDefault();
        Panel.tareas.abrir(info.event.extendedProps.tarea);
      },
      eventDrop: function (info) {
        moverEvento(info);
      },
      eventResize: function (info) {
        moverEvento(info);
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

        if (argumento.event.extendedProps.repite) {
          var repite = document.createElement('span');
          repite.className = 'evento-repite';
          repite.textContent = '↻';
          repite.title = 'Se repite semanalmente';
          repite.setAttribute('aria-label', 'Se repite semanalmente');
          contenido.appendChild(repite);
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

  function iniciarCalendario(sesion) {
    Panel.tareas.iniciar(sesion);

    leyenda = document.getElementById('calendario-leyenda');
    grilla = document.getElementById('calendario-grilla');
    mensajeCalendario = document.getElementById('calendario-mensaje');

    if (!leyenda || !grilla || !mensajeCalendario) {
      return;
    }

    if (calendarioIniciado) {
      calendario.updateSize();
      Panel.tareas.recargar();
      return;
    }

    if (!global.FullCalendar || typeof global.FullCalendar.Calendar !== 'function') {
      mostrarMensaje('No se pudo cargar FullCalendar. Revisá la conexión.', 'error');
      return;
    }

    crearCalendario();
    calendarioIniciado = true;
    Panel.tareas.alCambiar(render);
  }

  Panel.calendario = { iniciar: iniciarCalendario };
})(window);
