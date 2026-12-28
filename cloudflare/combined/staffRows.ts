type Columns = {room:string; roles:readonly string[]; groups:readonly string[]};

// Never guess between two similarly named destinations. Leave the choice in review.
function match(options:readonly string[],value:string){
    const lower=value.toLowerCase();
    const matches=options.flatMap((option,i)=>option.toLowerCase()===lower?[i]:[]);
    return matches.length===1?matches[0]:-1;
}

export function staffRows(text:string,{room,roles,groups}:Columns){
    if(text.length>24000)throw new Error('Paste at most 24,000 characters at a time. Nothing added.');
    const rows=text.replace(/^[\r\n]+|[\r\n]+$/g,'').split(/\r\n?|\n/).map(line=>line.split('\t').map(cell=>cell.trim()));
    const header=rows[0].map(cell=>cell.toLowerCase());
    const job=header.findIndex(cell=>/^(job|role|job\s*\/\s*role)$/.test(cell));
    const person=header.indexOf('name');
    const home=header.indexOf(room.toLowerCase());
    const labeled=person>=0 || (job>=0 && home>=0);
    if(labeled){
        if(person<0 || job<0 || header.length!==(home<0?2:3))
            throw new Error('Check the columns. Use Name, Job / role and optional '+room+'.');
        rows.shift();
    }
    if(!rows.length || rows.length>100)throw new Error('Use 1 to 100 rows.');
    return rows.map((cells,i)=>{
        const name=cells[labeled?person:0],role=cells[labeled?job:1],group=cells[labeled?home:2];
        if(cells.length>(labeled?header.length:3) || !name || name.length>75 || !role)
            throw new Error('Check row '+(i+1)+'. Enter a name and job, plus an optional '+room+'.');
        return {name,role:roles[match(roles,role)]??role,group:group?match(groups,group):0};
    });
}
