'use strict';
// SERVER ONLY. This file is never served to devices: ratings stay here until the draft ends.

const CATEGORIES = [
  'Mentality', 'Scoring', 'Height', 'Shooting', 'Handles', 'Passing',
  'Dunking', 'Build', 'Athleticism', 'Clutchness', 'Defense', 'Teammates',
];

// name | position | prime era | height (inches) |
// Mentality Scoring Shooting Handles Passing Dunking Build Athleticism Clutchness Defense Teammates
// (Height is calculated from real height so it stays consistent.)
const RAW = `
Michael Jordan|SG|1990s|78|99 99 83 89 80 95 82 97 99 95 92
LeBron James|SF|2010s|81|93 97 76 89 95 96 96 98 90 89 84
Kobe Bryant|SG|2000s|78|99 97 85 91 76 90 75 91 97 90 88
Kareem Abdul-Jabbar|C|1970s|86|89 98 45 45 68 80 79 82 89 87 90
Magic Johnson|PG|1980s|81|96 86 68 96 99 55 82 75 94 70 96
Larry Bird|SF|1980s|81|98 95 95 80 90 35 74 55 98 76 94
Shaquille O'Neal|C|2000s|85|78 95 8 40 58 96 99 90 80 79 86
Tim Duncan|PF|2000s|83|97 85 55 48 70 70 85 68 91 95 91
Stephen Curry|PG|2010s|74|92 97 99 98 88 20 52 72 93 58 93
Kevin Durant|SF|2010s|83|80 99 92 87 72 84 58 85 92 74 89
Hakeem Olajuwon|C|1990s|84|92 89 40 68 58 84 87 93 93 97 70
Wilt Chamberlain|C|1960s|85|74 99 12 45 72 95 98 98 58 88 78
Bill Russell|C|1960s|82|99 62 20 45 68 72 78 92 99 99 97
Oscar Robertson|PG|1960s|77|87 92 74 89 93 50 84 80 82 72 76
Jerry West|SG|1960s|74|94 92 87 83 80 40 62 80 97 86 85
Kevin Garnett|PF|2000s|83|93 84 66 65 75 82 76 91 76 95 78
Dirk Nowitzki|PF|2000s|84|91 93 92 58 58 45 74 54 93 55 76
Karl Malone|PF|1990s|81|84 92 62 45 66 80 96 83 62 80 82
Charles Barkley|PF|1990s|78|74 89 56 68 70 82 94 85 72 62 78
John Stockton|PG|1990s|73|93 70 82 87 98 5 55 60 83 82 81
Allen Iverson|SG|2000s|72|72 94 68 98 78 52 30 93 86 62 52
Dwyane Wade|SG|2000s|76|89 92 62 89 80 87 76 95 94 85 84
Chris Paul|PG|2010s|72|88 80 82 95 97 12 55 68 80 86 76
Steve Nash|PG|2000s|75|90 78 94 94 97 8 45 58 83 38 80
Jason Kidd|PG|2000s|76|88 62 58 85 96 30 73 79 78 87 70
Isiah Thomas|PG|1980s|73|86 85 66 97 90 30 52 84 91 75 87
Scottie Pippen|SF|1990s|80|82 76 62 82 80 85 76 92 72 96 95
Dennis Rodman|PF|1990s|79|58 28 12 40 52 40 80 87 70 95 92
Patrick Ewing|C|1990s|84|82 84 50 35 42 75 90 76 67 88 68
David Robinson|C|1990s|85|85 86 48 50 55 85 91 95 68 94 72
Moses Malone|C|1980s|82|85 88 25 32 32 72 90 77 80 78 75
Julius Erving|SF|1970s|79|90 90 55 80 70 97 68 96 87 80 82
Elgin Baylor|SF|1960s|77|84 91 60 75 70 70 80 90 78 66 82
George Gervin|SG|1970s|79|75 93 76 78 55 72 40 79 80 48 60
Pete Maravich|PG|1970s|77|68 88 75 97 90 30 52 76 70 40 40
Clyde Drexler|SG|1990s|79|82 85 65 82 76 93 74 95 75 76 83
Dominique Wilkins|SF|1980s|80|78 92 65 75 46 98 82 97 79 56 60
Gary Payton|PG|1990s|76|86 79 62 87 89 45 68 80 82 97 74
Reggie Miller|SG|1990s|79|91 82 96 66 58 30 38 62 97 62 73
Ray Allen|SG|2000s|77|94 83 97 74 62 75 62 82 95 68 85
Paul Pierce|SF|2000s|79|87 86 82 80 65 62 78 68 93 72 83
Vince Carter|SG|2000s|78|68 87 80 82 66 99 72 99 82 55 60
Tracy McGrady|SG|2000s|80|62 93 74 86 75 90 62 93 76 64 52
Yao Ming|C|2000s|90|88 80 58 30 46 55 90 40 66 77 62
Carmelo Anthony|SF|2000s|80|66 93 80 79 50 68 82 72 90 45 60
Dwight Howard|C|2010s|83|54 72 8 30 32 93 96 96 45 92 66
Pau Gasol|PF|2000s|84|84 80 66 55 74 62 66 62 80 72 82
Tony Parker|PG|2000s|74|86 80 62 90 82 8 46 80 85 60 93
Manu Ginobili|SG|2000s|78|93 79 79 87 82 68 60 80 93 73 93
Chris Bosh|PF|2010s|83|81 80 72 52 48 70 62 78 76 72 85
Russell Westbrook|PG|2010s|76|78 89 50 86 88 92 79 98 62 62 70
James Harden|SG|2010s|77|64 97 85 96 91 55 80 70 62 55 77
Kawhi Leonard|SF|2010s|79|90 91 85 79 65 78 88 87 94 97 85
Anthony Davis|PF|2010s|82|74 88 62 58 52 88 76 90 76 94 66
Giannis Antetokounmpo|PF|2020s|83|95 94 40 79 76 98 95 98 83 93 77
Nikola Jokic|C|2020s|83|93 95 87 80 99 25 88 40 94 65 75
Joel Embiid|C|2020s|84|70 95 77 62 56 72 95 76 62 87 68
Luka Doncic|PG|2020s|78|74 97 83 95 95 30 84 58 95 48 66
Jayson Tatum|SF|2020s|80|82 89 83 80 68 76 75 81 79 80 87
Devin Booker|SG|2020s|77|83 92 88 83 74 52 60 72 87 55 76
Damian Lillard|PG|2010s|74|90 92 92 90 80 55 58 78 96 42 66
Kyrie Irving|PG|2010s|74|56 91 91 99 74 35 50 77 95 50 80
Klay Thompson|SG|2010s|78|89 83 97 62 52 55 66 72 87 81 95
Draymond Green|PF|2010s|78|70 40 46 62 84 40 83 70 80 94 95
Jimmy Butler|SF|2020s|79|90 83 62 78 74 68 80 82 93 88 67
Paul George|SF|2010s|80|72 85 84 84 66 82 68 86 62 86 70
Zion Williamson|PF|2020s|78|62 86 30 72 62 97 98 95 62 52 55
Ja Morant|PG|2020s|74|52 84 56 93 86 95 34 97 82 45 60
Trae Young|PG|2020s|73|66 89 82 94 94 3 25 56 85 25 55
Shai Gilgeous-Alexander|PG|2020s|78|92 97 78 95 82 62 58 82 95 85 86
Anthony Edwards|SG|2020s|76|82 91 80 85 66 93 82 97 86 78 70
Victor Wembanyama|C|2020s|88|90 89 73 68 60 88 50 90 80 99 68
Donovan Mitchell|SG|2020s|75|80 90 83 88 68 87 70 93 82 58 70
Jalen Brunson|PG|2020s|74|92 89 82 93 82 3 68 56 96 48 72
Ben Wallace|C|2000s|81|87 25 3 25 40 68 95 88 68 98 83
Dikembe Mutombo|C|1990s|86|84 48 5 18 22 62 85 68 62 97 58
Alonzo Mourning|C|1990s|82|90 76 35 30 30 76 92 84 72 93 70
Chris Webber|PF|1990s|81|62 82 50 66 78 82 83 85 52 68 72
Shawn Kemp|PF|1990s|82|48 78 40 55 40 96 89 96 58 68 70
Penny Hardaway|PG|1990s|79|74 83 70 90 85 80 62 90 80 68 76
Grant Hill|SF|1990s|80|88 85 56 87 82 85 74 92 70 75 55
Karl-Anthony Towns|C|2020s|84|68 87 88 68 62 72 88 76 68 56 72
Derrick Rose|PG|2010s|74|80 86 55 94 78 86 64 98 84 62 74
Blake Griffin|PF|2010s|81|70 83 52 68 68 97 89 94 62 52 76
Amar'e Stoudemire|PF|2000s|82|64 85 48 45 32 92 86 92 72 45 76
Gilbert Arenas|PG|2000s|75|52 89 82 87 68 45 58 80 90 36 48
Kevin Love|PF|2010s|80|76 79 84 52 74 30 80 48 72 45 68
Robert Horry|PF|2000s|82|86 40 76 48 56 55 66 68 98 72 94
Muggsy Bogues|PG|1990s|63|89 36 45 93 88 1 18 84 62 66 50
Manute Bol|C|1980s|91|70 12 22 5 10 40 8 30 40 84 40
Kevin McHale|PF|1980s|82|84 84 45 45 45 55 72 62 80 90 96
Robert Parish|C|1980s|84|85 72 28 25 35 60 80 68 70 80 95
James Worthy|SF|1980s|81|86 83 55 70 62 84 68 88 93 70 96
Bill Walton|C|1970s|83|80 68 35 50 87 58 78 72 82 91 80
Willis Reed|C|1970s|81|98 76 52 35 42 45 89 66 91 85 86
John Havlicek|SF|1970s|77|95 84 70 72 72 35 68 84 94 87 92
Bob Cousy|PG|1950s|73|88 72 55 90 91 2 42 66 85 55 95
Walt Frazier|PG|1970s|76|91 80 70 87 83 30 72 80 93 94 86
Rick Barry|SF|1970s|79|68 91 84 70 80 40 52 74 86 66 66
Chauncey Billups|PG|2000s|75|94 78 87 82 83 25 72 62 95 80 90
Steve Kerr|PG|1990s|75|88 45 95 62 66 5 35 40 89 45 96
Metta World Peace|SF|2000s|79|30 62 58 58 45 55 94 72 70 93 72
Lamar Odom|PF|2000s|82|58 66 58 80 78 62 70 76 62 66 84
Jeremy Lin|PG|2010s|75|80 64 56 80 72 40 55 74 82 50 45
Chris Mullin|SF|1990s|78|85 87 94 76 72 30 60 48 84 55 70
Ben Simmons|PG|2010s|82|30 58 8 80 89 76 80 86 18 88 74
`;

const toHeight = (inches) => Math.max(1, Math.min(99, Math.round((inches - 63) * 3.6 + 8)));

const PLAYERS = `${RAW.trim()}\n${require('./players-more').trim()}`.split('\n').map((line, id) => {
  const [name, pos, era, inches, nums] = line.split('|');
  const r = nums.trim().split(/\s+/).map(Number);
  const ratings = [r[0], r[1], toHeight(Number(inches)), ...r.slice(2)];
  return { id, name, pos, era, ratings };
});

module.exports = { PLAYERS, CATEGORIES };
