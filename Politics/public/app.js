const state = {
      </div>

      <div class="card-box" style="margin-bottom:16px">
        <div class="item-title">Resumo de despesas por categoria</div>
        <div class="list" style="margin-top:12px">
          ${cats.length ? cats.map((cat) => `
            <div class="list-item">
              <div class="item-title">${cat.categoria}</div>
              <div class="item-sub">${cat.valorFormatado} · ${cat.percentual}% do total resumido</div>
            </div>
          `).join("") : `<div class="list-item"><div class="item-sub">Sem despesas resumidas para o ano consultado.</div></div>`}
        </div>
      </div>

      <div class="card-box">
        <div class="item-title">Proposições do parlamentar</div>
        <div class="list" style="margin-top:12px">
          ${props.length ? props.map((p) => `
            <div class="list-item">
              <div class="item-title">${p.siglaTipo} ${p.numero}/${p.ano}</div>
              <div class="item-sub">${p.ementa || "Sem ementa disponível."}</div>
            </div>
          `).join("") : `<div class="list-item"><div class="item-sub">Nenhuma proposição encontrada.</div></div>`}
        </div>
      </div>
    `;
  } catch (error) {
    elements.perfilContent.innerHTML = `<div class="status-box">Erro ao carregar perfil: ${error.message}</div>`;
  }
}

function bindEvents() {
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => showPage(btn.dataset.page));
  });

  elements.hamburgerBtn?.addEventListener("click", () => {
    elements.sidebar.classList.toggle("open");
  });

  elements.searchInput?.addEventListener("input", (e) => {
    searchDeputados(e.target.value);
  });

  elements.backToSearch?.addEventListener("click", () => {
    showPage("buscar");
  });
}

function init() {
  bindEvents();
  loadFeed();
}

init();