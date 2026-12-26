const Q=require("./static/query.js"),t=Q.today();
const notes=[{id:1,title:"Tập 1",kind:"",body:"---\ntags: [du-an]\nstatus: đang quay\n---\n- [ ] Quay cảnh 3 📅 2020-01-01 ⏫\n- [x] Viết thoại ✅ 2020-01-02\n```\n- [ ] giả\n```\n- [ ] Gọi khách 📅 "+t},{id:2,title:"Ánh sáng",kind:"wiki",body:"Mẹo #anh-sang\n- [ ] Đọc thêm"}];
const names=(l,s)=>{const r=Q.run(l,s,notes);return r.rows.map(x=>x.text||x["file.name"]).join("|")};
const eq=(a,b)=>{if(a!==b){console.log("SAI",a,"!=",b);process.exitCode=1}};
eq(names("dataview","TASK WHERE !completed AND due < date(today)"),"Quay cảnh 3 📅 2020-01-01 ⏫");
eq(names("dataview",'TASK FROM "Wiki"'),"Đọc thêm");
eq(names("dataview","TASK FROM #du-an WHERE completed OR contains(text, \"khach\") SORT text DESC LIMIT 1"),"Viết thoại ✅ 2020-01-02");
eq(names("dataview",'LIST FROM "Ghi chú" AND -#luu WHERE status = "đang quay"'),"Tập 1");
eq(names("dataview",'LIST WHERE contains(file.name, "from")'),"");
eq(JSON.stringify(Q.run("dataview",'TABLE status AS "Tình trạng", file.folder FROM #du-an',notes).cols),'[["status","Tình trạng"],["file.folder","file.folder"]]');
eq(names("tasks","not done\nhas due date\nsort by due reverse\nlimit 1"),"Gọi khách 📅 "+t);
eq(names("tasks","due before today\npriority is above medium"),"Quay cảnh 3 📅 2020-01-01 ⏫");
eq(Q.run("tasks","filter by function x",notes).odd.length,1);
eq(Q.run("tasks","description includes gọi",notes).rows[0].i,2);
for(const bad of ["XOA","LIST WHERE (","TASK GROUP BY x","LIST WHERE dur(1)","TASK LIMIT x","LIST FROM abc"]){try{Q.run("dataview",bad,notes);console.log("PHAI LOI",bad);process.exitCode=1}catch(e){if(e instanceof TypeError)console.log("TypeError",bad,e.message)}}
console.log("xong");
