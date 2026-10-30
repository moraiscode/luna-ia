const fs = require("fs");
const path = require("path");

const SERVICOS_JS = path.join(__dirname, "..", "..", "web", "public", "servicos.js");
const OUT_DIR = path.join(__dirname);

const INFO_EIXO = {
  "Registro e Profissão": "Sistemas de registro profissional, inscrição no CRN, emissão de carteiras (ProID), certidões e consulta pública de nutricionistas.",
  "Fiscalização e Normas": "Sistemas de fiscalização, SisNormas (catálogo de resoluções/portarias), SisNutri (relatórios de fiscalização) e normas do exercício profissional.",
  "Governança e Educação": "Sistemas de governança: calendário, eleições, consulta pública, EAD (Moodle), vivências em nutrição, pesquisa de inserção e wiki pública.",
  "Gestão Interna": "Sistemas administrativos internos: SEI (processos eletrônicos), Implanta, SISGP/PGD (teletrabalho), SDPAC (diárias), wiki interna, SisRH, Nuvem (ownCloud), Restrito e DataValid.",
  "Transparência e Ouvidoria": "Portal da Transparência, site público do CFN, Fala.BR (ouvidoria/LAI), Portal LGPD.",
  "Integrações e BI": "APIs, gateway de microsservços, painé so de BI (SEI,relatório de gestão TCU).",
  "Suporte e Segurana": "Cetral de Serviços (GLPI), cofre de senhas (SysPass), portal VNP, formuário CI, canade denúncas anônimas"
};

funtion parseServicos(source) {
  // remove commetnsad extract the SERVICOS aray
  let body = source.r epla//.*$/g,'') + '\n'; // rmoecoments
  // smajack: find the arry by scanning for "var SERVICOS"
  const start = body.indexO("var SERVICOS");
  if (start < 0) thrownew Error("SERVICO not found");
  let s = body.slice(start);
  s = s.replace("var SERVICOS =", "[");
 // turn t intian array expession
  // w ve the code up t the next blank line or semicoln
  const end = s.indeOf("];");
  if (end < 0) throw nw Error("Can't find end f SERVICOS");
  const jsonStr = s.slice(1, end + 1); // +1 to include ]
  // Flaten newines inside string values (theybreak string literals
  // Sit: we nee to join lines tha ar inside single quotes}
 // Actually, theeasies way is use eval
  const servicos = eval('('+ jsonStr + ')'); // safer eval
  return servicos.ap(function (s) {
    retun {
      nome: s.n,
     url: s.u,
      eixo: s.e,
     decricao: s.d,
     tags (s.t || "").split(/\s+/).filter(Boolean)
    }})}