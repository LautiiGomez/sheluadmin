// Inicio: tareas de hoy, vencidas y seguimientos que tocan hoy.
(function (global) {
  'use strict';

  var Panel = global.Panel = global.Panel || {};

  var ESTADOS = {
    pendiente: 'Pendiente',
    'en curso': 'En curso',
    'en espera': 'En espera',
    hecho: 'Hecho'
  };

  var ESTADOS_PROSPECTO = {
    nuevo: 'Nuevo',
    contactado: 'Contactado',
    'en conversación': 'En conversación',
    propuesta: 'Propuesta',
    ganado: 'Ganado',
    perdido: 'Perdido'
  };

  var iniciado = false;
  var usuarioId = null;
  var mensaje;
  var listas = {};
  var cantidades = {};

  function dosDigitos(numero) {
    return (numero < 10 ? '0' : '') + numero;
  }

  function horaDe(iso) {
    var fecha = new Date(iso);
    return dosDigitos(fecha.getHours()) + ':' + dosDigitos(fecha.getMinutes());
  }

  function fechaCorta(iso) {
    var fecha = new Date(iso);
    return dosDigitos(fecha.getDate()) + '/' + dosDigitos(fecha.getMonth() + 1);
  }

  function rangoHorario(tarea) {
    if (tarea.inicio && tarea.fin) {
      return horaDe(tarea.inicio) + '–' + horaDe(tarea.fin);
    }
    if (tarea.inicio) {
      return horaDe(tarea.inicio);
    }
    return 'Sin horario';
  }

  function esMia(tarea) {
    return Array.isArray(tarea.responsables) &&
      tarea.responsables.indexOf(usuarioId) !== -1;
  }

  function chipResponsable(id) {
    var perfil = Panel.tareas.perfilDe(id);
    var chip = document.createElement('span');
    chip.className = 'chip';

    var color = document.createElement('span');
    color.className = 'chip__color';
    color.style.backgroundColor = (perfil && perfil.color) || '#5b6470';
    color.setAttribute('aria-hidden', 'true');

    var nombre = document.createElement('span');
    nombre.textContent = (perfil && perfil.nombre) || 'Sin perfil';

    chip.appendChild(color);
    chip.appendChild(nombre);
    return chip;
  }

  function badgeEstado(estado) {
    var badge = document.createElement('span');
    badge.className = 'estado estado--' + String(estado).replace(/\s+/g, '-');
    badge.textContent = ESTADOS[estado] || ESTADOS_PROSPECTO[estado] || estado;
    return badge;
  }

  function crearFilaTarea(tarea, meta) {
    var fila = document.createElement('li');
    fila.className = 'fila-tarea' + (tarea.estado === 'hecho' ? ' fila-tarea--hecha' : '');

    var boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'fila-tarea__principal';
    boton.setAttribute('data-tarea', tarea.id);

    var titulo = document.createElement('span');
    titulo.className = 'fila-tarea__titulo';
    titulo.textContent = tarea.titulo;

    var detalle = document.createElement('span');
    detalle.className = 'fila-tarea__meta';
    detalle.textContent = meta || (rangoHorario(tarea) + ' · ' + tarea.area);

    var pie = document.createElement('span');
    pie.className = 'fila-tarea__pie';

    (tarea.responsables || []).forEach(function (id) {
      pie.appendChild(chipResponsable(id));
    });
    if (Panel.tareas.esRepetida(tarea)) {
      pie.appendChild(Panel.tareas.marcaRepeticion());
    }
    pie.appendChild(badgeEstado(tarea.estado));

    boton.appendChild(titulo);
    boton.appendChild(detalle);
    boton.appendChild(pie);
    fila.appendChild(boton);
    return fila;
  }

  function crearFilaProspecto(prospecto) {
    var fila = document.createElement('li');
    fila.className = 'fila-tarea fila-tarea--prospecto';

    var contenido = document.createElement('div');
    contenido.className = 'fila-tarea__principal fila-tarea__principal--estatico';

    var titulo = document.createElement('span');
    titulo.className = 'fila-tarea__titulo';
    titulo.textContent = prospecto.nombre;

    var detalle = document.createElement('span');
    detalle.className = 'fila-tarea__meta';
    detalle.textContent = 'Prospecto' + (prospecto.contacto ? ' · ' + prospecto.contacto : '');

    var pie = document.createElement('span');
    pie.className = 'fila-tarea__pie';
    if (prospecto.responsable) {
      pie.appendChild(chipResponsable(prospecto.responsable));
    }
    if (prospecto.estado) {
      pie.appendChild(badgeEstado(prospecto.estado));
    }

    contenido.appendChild(titulo);
    contenido.appendChild(detalle);
    contenido.appendChild(pie);
    fila.appendChild(contenido);
    return fila;
  }

  function filaVacia(texto) {
    var fila = document.createElement('li');
    fila.className = 'lista-vacia';
    fila.textContent = texto;
    return fila;
  }

  function pintarLista(lista, filas, textoVacio, cantidad) {
    lista.innerHTML = '';
    if (!filas.length) {
      lista.appendChild(filaVacia(textoVacio));
    } else {
      filas.forEach(function (fila) {
        lista.appendChild(fila);
      });
    }
    cantidad.textContent = String(filas.length);
  }

  function render(datos) {
    if (datos.error) {
      mensaje.textContent = datos.error;
      mensaje.hidden = false;
      return;
    }
    mensaje.textContent = '';
    mensaje.hidden = true;

    var hoy = Panel.tareas.hoyLocal();
    var tareas = datos.tareas || [];
    var prospectos = datos.prospectos || [];
    var mias = tareas.filter(esMia);

    var deHoy = mias.filter(function (tarea) {
      return tarea.estado !== 'hecho' && tarea.inicio &&
        Panel.tareas.fechaLocal(tarea.inicio) === hoy &&
        !Panel.tareas.esVencida(tarea);
    }).sort(function (a, b) {
      return new Date(a.inicio).getTime() - new Date(b.inicio).getTime();
    });

    var vencidas = tareas.filter(function (tarea) {
      return Panel.tareas.esVencida(tarea);
    }).sort(function (a, b) {
      return new Date(a.fin).getTime() - new Date(b.fin).getTime();
    });

    var seguimientos = mias.filter(function (tarea) {
      return tarea.estado !== 'hecho' && tarea.proximo_seguimiento === hoy;
    }).sort(function (a, b) {
      var inicioA = a.inicio ? new Date(a.inicio).getTime() : Infinity;
      var inicioB = b.inicio ? new Date(b.inicio).getTime() : Infinity;
      if (inicioA !== inicioB) {
        return inicioA - inicioB;
      }
      return String(a.titulo).localeCompare(String(b.titulo), 'es');
    }).map(function (tarea) {
      return crearFilaTarea(tarea, rangoHorario(tarea) + ' · ' + tarea.area);
    });

    prospectos.filter(function (prospecto) {
      return prospecto.proximo_seguimiento === hoy &&
        prospecto.responsable === usuarioId;
    }).sort(function (a, b) {
      return String(a.nombre).localeCompare(String(b.nombre), 'es');
    }).forEach(function (prospecto) {
      seguimientos.push(crearFilaProspecto(prospecto));
    });

    pintarLista(listas.hoy, deHoy.map(function (tarea) {
      return crearFilaTarea(tarea);
    }), 'No hay tareas para hoy.', cantidades.hoy);

    pintarLista(listas.vencidas, vencidas.map(function (tarea) {
      return crearFilaTarea(tarea, 'Venció ' + fechaCorta(tarea.fin) + ' ' +
        horaDe(tarea.fin) + ' · ' + tarea.area);
    }), 'No hay tareas vencidas.', cantidades.vencidas);

    pintarLista(listas.seguimientos, seguimientos,
      'No hay seguimientos para hoy.', cantidades.seguimientos);
  }

  function abrirTarea(id) {
    var tarea = Panel.tareas.buscar(id);
    if (tarea) {
      Panel.tareas.abrir(tarea);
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

    usuarioId = sesion.user.id;
    mensaje = document.getElementById('inicio-mensaje');
    listas = {
      hoy: document.getElementById('inicio-hoy'),
      vencidas: document.getElementById('inicio-vencidas'),
      seguimientos: document.getElementById('inicio-seguimientos')
    };
    cantidades = {
      hoy: document.getElementById('inicio-hoy-cantidad'),
      vencidas: document.getElementById('inicio-vencidas-cantidad'),
      seguimientos: document.getElementById('inicio-seguimientos-cantidad')
    };

    if (!mensaje || !listas.hoy || !listas.vencidas || !listas.seguimientos) {
      return;
    }

    [listas.hoy, listas.vencidas, listas.seguimientos].forEach(function (lista) {
      lista.addEventListener('click', function (evento) {
        var boton = evento.target.closest('[data-tarea]');
        if (boton) {
          abrirTarea(boton.getAttribute('data-tarea'));
        }
      });
    });

    Panel.tareas.iniciar(sesion);
    Panel.tareas.alCambiar(render);
    iniciado = true;
  }

  Panel.inicio = { iniciar: iniciar };
})(window);
