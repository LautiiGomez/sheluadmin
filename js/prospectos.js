// Prospectos: lista simple con alta y edición, y tarea de seguimiento.
(function (global) {
  'use strict';

  var Panel = global.Panel = global.Panel || {};

  var ESTADOS = {
    nuevo: 'Nuevo',
    contactado: 'Contactado',
    'en conversación': 'En conversación',
    propuesta: 'Propuesta',
    ganado: 'Ganado',
    perdido: 'Perdido'
  };

  var COLOR_SIN_PERFIL = '#5b6470';

  var cliente = null;
  var usuarioId = null;
  var iniciado = false;
  var lista;
  var mensaje;
  var dialogo;
  var formulario;
  var tituloDialogo;
  var campoNombre;
  var campoContacto;
  var campoEstado;
  var campoResponsable;
  var campoSeguimiento;
  var campoNotas;
  var mensajeDialogo;
  var botonGuardar;
  var prospectoEditando = null;
  var ocupado = false;

  function mostrar(texto, tipo) {
    mensaje.textContent = texto;
    mensaje.className = 'mensaje' + (tipo ? ' mensaje--' + tipo : '');
    mensaje.hidden = false;
  }

  function limpiarMensaje() {
    mensaje.textContent = '';
    mensaje.hidden = true;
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

  function fechaCorta(valor) {
    if (!valor) {
      return '';
    }
    var partes = String(valor).slice(0, 10).split('-');
    if (partes.length !== 3) {
      return String(valor);
    }
    return partes[2] + '/' + partes[1];
  }

  function slugEstado(estado) {
    return String(estado || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, '-')
      .toLowerCase();
  }

  function badgeEstado(estado) {
    var badge = document.createElement('span');
    badge.className = 'estado estado--' + slugEstado(estado);
    badge.textContent = ESTADOS[estado] || estado;
    return badge;
  }

  function chipResponsable(id) {
    var perfil = Panel.tareas.perfilDe(id);
    var chip = document.createElement('span');
    chip.className = 'chip';

    var color = document.createElement('span');
    color.className = 'chip__color';
    color.style.backgroundColor = (perfil && perfil.color) || COLOR_SIN_PERFIL;
    color.setAttribute('aria-hidden', 'true');

    var nombre = document.createElement('span');
    nombre.textContent = (perfil && perfil.nombre) || 'Sin perfil';

    chip.appendChild(color);
    chip.appendChild(nombre);
    return chip;
  }

  function buscar(id) {
    var prospectos = Panel.tareas.prospectos();
    for (var i = 0; i < prospectos.length; i += 1) {
      if (prospectos[i].id === id) {
        return prospectos[i];
      }
    }
    return null;
  }

  function crearBoton(texto, atributo, id) {
    var boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'boton boton--secundario boton--chico';
    boton.textContent = texto;
    boton.setAttribute(atributo, id);
    return boton;
  }

  function crearFila(prospecto) {
    var fila = document.createElement('li');
    fila.className = 'fila-tarea fila-prospecto';

    var contenido = document.createElement('div');
    contenido.className = 'fila-tarea__principal fila-tarea__principal--estatico';

    var titulo = document.createElement('span');
    titulo.className = 'fila-tarea__titulo';
    titulo.textContent = prospecto.nombre;

    var detalle = document.createElement('span');
    detalle.className = 'fila-tarea__meta';
    var partes = [];
    if (prospecto.contacto) {
      partes.push(prospecto.contacto);
    }
    if (prospecto.proximo_seguimiento) {
      partes.push('Seguimiento ' + fechaCorta(prospecto.proximo_seguimiento));
    }
    detalle.textContent = partes.length ? partes.join(' · ') : 'Sin contacto ni seguimiento';

    var pie = document.createElement('span');
    pie.className = 'fila-tarea__pie';
    if (prospecto.responsable) {
      pie.appendChild(chipResponsable(prospecto.responsable));
    }
    pie.appendChild(badgeEstado(prospecto.estado));

    contenido.appendChild(titulo);
    contenido.appendChild(detalle);
    contenido.appendChild(pie);

    var acciones = document.createElement('div');
    acciones.className = 'fila-tarea__acciones';
    acciones.appendChild(crearBoton('Crear tarea de seguimiento', 'data-prospecto-tarea',
      prospecto.id));
    acciones.appendChild(crearBoton('Editar', 'data-prospecto-editar', prospecto.id));

    fila.appendChild(contenido);
    fila.appendChild(acciones);
    return fila;
  }

  function render(datos) {
    if (!lista) {
      return;
    }

    if (datos.error) {
      lista.innerHTML = '';
      mostrar(datos.error, 'error');
      return;
    }

    limpiarMensaje();
    lista.innerHTML = '';

    var prospectos = (datos.prospectos || []).slice().sort(function (a, b) {
      return String(a.nombre).localeCompare(String(b.nombre), 'es');
    });

    if (!prospectos.length) {
      var vacio = document.createElement('li');
      vacio.className = 'lista-vacia';
      vacio.textContent = 'Todavía no hay prospectos cargados.';
      lista.appendChild(vacio);
      return;
    }

    prospectos.forEach(function (prospecto) {
      lista.appendChild(crearFila(prospecto));
    });
  }

  function pintarResponsables(seleccionado) {
    var perfiles = Panel.tareas.perfilesOrdenados();
    campoResponsable.innerHTML = '';

    if (!perfiles.length) {
      var opcion = document.createElement('option');
      opcion.value = '';
      opcion.textContent = 'Sin perfiles';
      campoResponsable.appendChild(opcion);
      return;
    }

    perfiles.forEach(function (perfil) {
      var opcion = document.createElement('option');
      opcion.value = perfil.id;
      opcion.textContent = perfil.nombre;
      campoResponsable.appendChild(opcion);
    });

    var existe = perfiles.some(function (perfil) {
      return perfil.id === seleccionado;
    });
    if (existe) {
      campoResponsable.value = seleccionado;
    } else if (perfiles.some(function (perfil) { return perfil.id === usuarioId; })) {
      campoResponsable.value = usuarioId;
    } else {
      campoResponsable.value = perfiles[0].id;
    }
  }

  function abrirNuevo() {
    if (!Panel.tareas.perfiles().length) {
      mostrar('Primero guardá tu perfil en Mi perfil.', 'error');
      return;
    }

    prospectoEditando = null;
    formulario.reset();
    ocultarMensajeDialogo();
    tituloDialogo.textContent = 'Nuevo prospecto';
    campoEstado.value = 'nuevo';
    campoSeguimiento.value = '';
    pintarResponsables(usuarioId);
    botonGuardar.textContent = 'Crear prospecto';
    dialogo.showModal();
    campoNombre.focus();
  }

  function abrirEdicion(id) {
    var prospecto = buscar(id);
    if (!prospecto) {
      return;
    }

    prospectoEditando = prospecto;
    formulario.reset();
    ocultarMensajeDialogo();
    tituloDialogo.textContent = 'Editar prospecto';
    campoNombre.value = prospecto.nombre || '';
    campoContacto.value = prospecto.contacto || '';
    campoEstado.value = ESTADOS[prospecto.estado] ? prospecto.estado : 'nuevo';
    campoSeguimiento.value = prospecto.proximo_seguimiento || '';
    campoNotas.value = prospecto.notas || '';
    pintarResponsables(prospecto.responsable);
    botonGuardar.textContent = 'Guardar cambios';
    dialogo.showModal();
    campoNombre.focus();
  }

  function datosFormulario() {
    var contacto = campoContacto.value.trim();
    var notas = campoNotas.value.trim();
    return {
      nombre: campoNombre.value.trim(),
      contacto: contacto || null,
      estado: campoEstado.value,
      proximo_seguimiento: campoSeguimiento.value || null,
      responsable: campoResponsable.value || null,
      notas: notas || null
    };
  }

  async function guardar(evento) {
    evento.preventDefault();
    if (ocupado) {
      return;
    }
    ocultarMensajeDialogo();

    var datos = datosFormulario();
    if (!datos.nombre) {
      mostrarMensajeDialogo('Escribí el nombre del prospecto.', 'error');
      campoNombre.focus();
      return;
    }
    if (!datos.responsable) {
      mostrarMensajeDialogo('Elegí un responsable.', 'error');
      return;
    }

    ocupado = true;
    botonGuardar.disabled = true;
    try {
      var resultado;
      if (prospectoEditando) {
        resultado = await cliente.from('prospectos')
          .update(datos)
          .eq('id', prospectoEditando.id);
      } else {
        resultado = await cliente.from('prospectos').insert(datos);
      }

      if (resultado.error) {
        mostrarMensajeDialogo('No se pudo guardar el prospecto: ' + resultado.error.message,
          'error');
        return;
      }

      dialogo.close();
      prospectoEditando = null;
      await Panel.tareas.recargar();
      mostrar('Prospecto guardado.', 'ok');
    } catch (error) {
      mostrarMensajeDialogo('No se pudo guardar el prospecto. Revisá la conexión.', 'error');
    } finally {
      ocupado = false;
      botonGuardar.disabled = false;
    }
  }

  function manejarLista(evento) {
    var editar = evento.target.closest('[data-prospecto-editar]');
    if (editar) {
      abrirEdicion(editar.getAttribute('data-prospecto-editar'));
      return;
    }

    var crear = evento.target.closest('[data-prospecto-tarea]');
    if (crear) {
      var prospecto = buscar(crear.getAttribute('data-prospecto-tarea'));
      if (prospecto) {
        Panel.tareas.abrirNueva({ titulo: prospecto.nombre });
      }
    }
  }

  function iniciar(sesion) {
    if (!Panel.tareas) {
      return;
    }
    if (iniciado) {
      Panel.tareas.recargar();
      return;
    }

    cliente = Panel.auth.cliente;
    usuarioId = sesion.user.id;
    lista = document.getElementById('prospectos-lista');
    mensaje = document.getElementById('prospectos-mensaje');
    var botonNuevo = document.getElementById('prospectos-nuevo');
    dialogo = document.getElementById('dialogo-prospecto');
    formulario = document.getElementById('formulario-prospecto');

    if (!lista || !mensaje || !botonNuevo || !dialogo || !formulario) {
      return;
    }

    tituloDialogo = document.getElementById('titulo-dialogo-prospecto');
    campoNombre = document.getElementById('prospecto-nombre');
    campoContacto = document.getElementById('prospecto-contacto');
    campoEstado = document.getElementById('prospecto-estado');
    campoResponsable = document.getElementById('prospecto-responsable');
    campoSeguimiento = document.getElementById('prospecto-seguimiento');
    campoNotas = document.getElementById('prospecto-notas');
    mensajeDialogo = document.getElementById('prospecto-mensaje');
    botonGuardar = formulario.querySelector('button[type="submit"]');
    var botonCancelar = document.getElementById('prospecto-cancelar');

    if (!tituloDialogo || !campoNombre || !campoContacto || !campoEstado ||
      !campoResponsable || !campoSeguimiento || !campoNotas || !mensajeDialogo ||
      !botonGuardar || !botonCancelar) {
      return;
    }

    botonNuevo.addEventListener('click', abrirNuevo);
    lista.addEventListener('click', manejarLista);
    formulario.addEventListener('submit', guardar);
    botonCancelar.addEventListener('click', function () {
      dialogo.close();
    });

    Panel.tareas.iniciar(sesion);
    Panel.tareas.alCambiar(render);
    iniciado = true;
  }

  Panel.prospectos = { iniciar: iniciar };
})(window);
